//! Sign-in and the Moonwalk server. No secret lives in the app: the AI and voice keys stay on the server.

use crate::{live::Live, update};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{path::PathBuf, sync::Mutex, time::Duration, time::Instant};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::{mpsc, Notify},
};
use tokio_tungstenite::tungstenite::Message;

// Both are public by design. Row Level Security protects the data.
const URL: &str = "https://fylqlenmittrkeksbmyw.supabase.co";
const KEY: &str = "sb_publishable_Y5QWrq6JsFb824tDzddhzQ_rqTtEWPU";
// Listed in Supabase under Authentication > URL Configuration > Redirect URLs.
const PORT: u16 = 53682;
const PROVIDERS: [&str; 2] = ["google", "github"];

pub const OFFLINE: &str = "offline";
pub const SIGNED_OUT: &str = "signed out";

#[derive(Clone, Debug, Serialize)]
pub struct User {
    pub name: String,
    pub email: String,
}

struct Session {
    access: String,
    refresh: String,
    until: Instant,
    user: User,
}

pub struct Net {
    http: reqwest::Client,
    url: String,
    file: PathBuf,
    session: tokio::sync::Mutex<Option<Session>>,
    cancel: Mutex<std::sync::Arc<Notify>>,
}

impl Net {
    pub fn new(folder: PathBuf) -> Self {
        // Only test builds can point at a test server. The app we ship always uses the real one.
        let url = if cfg!(any(debug_assertions, feature = "driven")) { std::env::var("MOONWALK_URL").unwrap_or(URL.into()) } else { URL.into() };
        Self {
            http: reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(8))
                .timeout(Duration::from_secs(60))
                .pool_idle_timeout(Duration::from_secs(300))
                .build()
                .expect("TLS is built in"),
            url,
            file: folder.join("session"),
            session: Default::default(),
            cancel: Default::default(),
        }
    }

    async fn auth(&self, path: &str, body: Option<Value>) -> Result<Value, (u16, String)> {
        let url = format!("{}/auth/v1/{path}", self.url);
        let request = match body {
            Some(body) => self.http.post(url).json(&body),
            None => self.http.get(url),
        };
        let response = request.header("apikey", KEY).send().await.map_err(|_| (0, OFFLINE.to_string()))?;
        let status = response.status().as_u16();
        let data: Value = response.json().await.unwrap_or_default();
        if status < 400 {
            return Ok(data);
        }
        let message = ["msg", "error_description", "message"].iter().find_map(|k| data[k].as_str()).unwrap_or("Sign-in failed.");
        Err((status, message.into()))
    }

    pub async fn providers(&self) -> Result<Vec<&'static str>, String> {
        let settings = self.auth("settings", None).await.map_err(|e| e.1)?;
        Ok(PROVIDERS.into_iter().filter(|p| settings["external"][p] == true).collect())
    }

    fn keep(&self, slot: &mut Option<Session>, data: &Value) -> Result<User, String> {
        let session = read_session(data).ok_or("Sign-in failed.")?;
        if let Some(sealed) = crate::os::vault::seal(session.refresh.as_bytes()) {
            let _ = keep_private(&self.file, &sealed);
        }
        let user = session.user.clone();
        *slot = Some(session);
        Ok(user)
    }

    /// Signs back in from the saved token. Only a rejected token is thrown away:
    /// being offline must not sign anyone out.
    async fn refresh(&self, slot: &mut Option<Session>) -> Result<Option<User>, String> {
        let saved = match slot {
            Some(s) => Some(s.refresh.clone()),
            None => std::fs::read(&self.file).ok().and_then(|b| crate::os::vault::open(&b)).and_then(|b| String::from_utf8(b).ok()),
        };
        let Some(token) = saved else { return Ok(None) };
        match self.auth("token?grant_type=refresh_token", Some(json!({ "refresh_token": token }))).await {
            Ok(data) => self.keep(slot, &data).map(Some),
            Err((400 | 401 | 403, _)) => {
                *slot = None;
                let _ = std::fs::remove_file(&self.file);
                Ok(None)
            }
            Err((_, message)) => Err(message),
        }
    }

    pub async fn restore(&self) -> Result<Option<User>, String> {
        self.refresh(&mut *self.session.lock().await).await
    }

    async fn token(&self) -> Result<String, String> {
        let mut slot = self.session.lock().await;
        if let Some(s) = slot.as_ref().filter(|s| s.until > Instant::now()) {
            return Ok(s.access.clone());
        }
        self.refresh(&mut slot).await?;
        slot.as_ref().map(|s| s.access.clone()).ok_or(SIGNED_OUT.into())
    }

    /// What the newest version is, if this one isn't it.
    pub async fn newer(&self) -> Result<Option<update::Newer>, String> {
        let list: Value = self.http.get(format!("{}/versions.json", update::from())).send().await.and_then(|r| r.error_for_status()).map_err(|_| OFFLINE)?.json().await.map_err(|_| OFFLINE)?;
        Ok(update::newer(&list, env!("CARGO_PKG_VERSION")))
    }

    /// Downloads it, telling how far it is from 0 to 1, and makes sure it is the one that was announced.
    #[cfg(windows)]
    pub async fn download(&self, new: &update::Newer, tell: impl Fn(f64)) -> Result<Vec<u8>, String> {
        let file = fetch(&self.http, &format!("{}/{}", update::from(), new.file), tell).await?;
        let is: String = Sha256::digest(&file).iter().map(|b| format!("{b:02x}")).collect();
        if is != new.sha256 { return Err("That download arrived broken, so I left it. Try again.".into()) }
        Ok(file)
    }

    pub async fn sign_in(&self, provider: &str) -> Result<User, String> {
        if !PROVIDERS.contains(&provider) {
            return Err("Unknown sign-in.".into());
        }
        let cancel = std::sync::Arc::new(Notify::new());
        std::mem::replace(&mut *self.cancel.lock().unwrap(), cancel.clone()).notify_one();
        // Give a replaced sign-in a moment to free the port.
        let mut listener = TcpListener::bind(("127.0.0.1", PORT)).await;
        for _ in 0..20 {
            if listener.is_ok() { break }
            tokio::time::sleep(Duration::from_millis(25)).await;
            listener = TcpListener::bind(("127.0.0.1", PORT)).await;
        }
        let listener = listener.map_err(|_| format!("Another program is using port {PORT}. Close it and try again."))?;

        let mut random = [0u8; 32];
        getrandom::fill(&mut random).map_err(|_| "The computer gave no random numbers.")?;
        let verifier = URL_SAFE_NO_PAD.encode(random);
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(&verifier));
        crate::os::shell_open(&format!(
            "{}/auth/v1/authorize?provider={provider}&redirect_to=http%3A%2F%2F127.0.0.1%3A{PORT}%2Fcallback&code_challenge={challenge}&code_challenge_method=s256",
            self.url
        ))?;
        let code = tokio::select! {
            code = wait_for_code(listener) => code?,
            _ = cancel.notified() => return Err("replaced".into()),
            _ = tokio::time::sleep(Duration::from_secs(300)) => return Err("Sign-in took too long. Try again.".into()),
        };
        let data = self.auth("token?grant_type=pkce", Some(json!({ "auth_code": code, "code_verifier": verifier }))).await.map_err(|e| e.1)?;
        self.keep(&mut *self.session.lock().await, &data)
    }

    pub async fn sign_out(&self) {
        let _ = std::fs::remove_file(&self.file);
        if let Some(s) = self.session.lock().await.take() {
            let _ = self.http.post(format!("{}/auth/v1/logout?scope=local", self.url)).header("apikey", KEY).bearer_auth(s.access).send().await;
        }
    }

    // ---------- the Moonwalk server ----------

    async fn call(&self, path: &str, build: impl FnOnce(reqwest::RequestBuilder) -> reqwest::RequestBuilder) -> Result<reqwest::Response, String> {
        let token = self.token().await?;
        let request = self.http.post(format!("{}/functions/v1/moonwalk/{path}", self.url)).header("apikey", KEY).bearer_auth(token);
        let response = build(request).send().await.map_err(|_| OFFLINE.to_string())?;
        if response.status().is_success() {
            return Ok(response);
        }
        let status = response.status().as_u16();
        let data: Value = response.json().await.unwrap_or_default();
        Err(match (status, data["error"].as_str()) {
            (_, Some(message)) => message.into(),
            (404, _) => "My brain isn’t plugged in yet. The Moonwalk server still needs setting up.".into(),
            _ => format!("The Moonwalk server had a problem ({status})."),
        })
    }

    pub async fn think(&self, body: &Value) -> Result<Value, String> {
        self.call("think", |r| r.json(body)).await?.json().await.map_err(|_| "The answer got lost on the way.".into())
    }

    /// Opens a live conversation. The server sets it up and says where it is. After that this computer talks to it directly.
    pub async fn live(&self, about: &Value) -> Result<Live, String> {
        let door: Value = self.call("live", |r| r.json(about)).await?.json().await.map_err(|_| OFFLINE)?;
        Self::line(door).await
    }
    /// Goes through the door the server opened.
    pub async fn line(door: Value) -> Result<Live, String> {
        // One that was set up for a phone would look for buttons a computer doesn't have.
        if door["device"] != "computer" { return Err(OFFLINE.into()) }
        let url = door["url"].as_str().unwrap_or_default().to_string();
        let opening = tokio::time::timeout(Duration::from_secs(6), tokio_tungstenite::connect_async(url)).await;
        let Ok(Ok((mut socket, _))) = opening else { return Err(OFFLINE.into()) };
        let hello = socket.send(Message::text(door["hello"].to_string())).await;
        let first = tokio::time::timeout(Duration::from_secs(6), async { loop { match socket.next().await? { Ok(m) if m.is_text() || m.is_binary() => return Some(m.into_data()), Ok(_) => {}, Err(_) => return None } } }).await;
        let first: Value = first.ok().flatten().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        if hello.is_err() || first.get("setupComplete").is_none() { return Err(OFFLINE.into()) }

        let ((out, mut from_us), (to_us, messages)) = (mpsc::unbounded_channel::<Value>(), mpsc::unbounded_channel());
        tauri::async_runtime::spawn(async move {
            let mut alive = tokio::time::interval(Duration::from_secs(20));
            loop {
                let sent = tokio::select! {
                    message = from_us.recv() => match message { Some(m) => socket.send(Message::text(m.to_string())).await, None => break },
                    message = socket.next() => match message {
                        Some(Ok(m)) if m.is_text() || m.is_binary() => { if let Ok(m) = serde_json::from_slice(&m.into_data()) { let _ = to_us.send(m); } continue }
                        Some(Ok(m)) if !m.is_close() => continue,
                        _ => break,
                    },
                    _ = alive.tick() => socket.send(Message::Ping(Default::default())).await,
                };
                if sent.is_err() { break }
            }
            let _ = socket.close(None).await;
        });
        Ok(Live::new(out, messages))
    }

    /// Sends only the user's own words and the notes, never what is on screen. A web page can't write to the memory.
    pub async fn remember(&self, body: &Value) -> Result<Value, String> {
        self.call("remember", |r| r.json(body)).await?.json().await.map_err(|_| OFFLINE.into())
    }

    /// One look at the screen, for something they want to be told about.
    pub async fn watch(&self, body: &Value) -> Result<Value, String> {
        self.call("watch", |r| r.json(body)).await?.json().await.map_err(|_| OFFLINE.into())
    }

    /// Who is signed in, for finding their own memory.
    pub async fn who(&self) -> Result<String, String> {
        self.session.lock().await.as_ref().map(|s| s.user.email.clone()).ok_or(SIGNED_OUT.into())
    }

    pub async fn speak(&self, text: &str) -> Result<Vec<u8>, String> {
        let response = self.call("speak", |r| r.json(&json!({ "text": text }))).await?;
        response.bytes().await.map(|b| b.to_vec()).map_err(|_| OFFLINE.into())
    }

    pub async fn listen(&self, wav: Vec<u8>) -> Result<String, String> {
        let data: Value = self.call("listen", |r| r.header("content-type", "audio/wav").body(wav)).await?.json().await.unwrap_or_default();
        Ok(data["text"].as_str().unwrap_or("").trim().into())
    }

    pub async fn usage(&self) -> Result<Value, String> {
        self.call("usage", |r| r.header("content-length", "0")).await?.json().await.map_err(|_| OFFLINE.into())
    }
}

fn read_session(data: &Value) -> Option<Session> {
    let meta = &data["user"]["user_metadata"];
    let full = ["full_name", "name", "user_name"].iter().find_map(|k| meta[k].as_str()).unwrap_or("");
    Some(Session {
        access: data["access_token"].as_str()?.into(),
        refresh: data["refresh_token"].as_str()?.into(),
        until: Instant::now() + Duration::from_secs(data["expires_in"].as_u64().unwrap_or(3600).saturating_sub(60)),
        user: User { name: full.split_whitespace().next().unwrap_or("").into(), email: data["user"]["email"].as_str().unwrap_or("").into() },
    })
}

/// Pulls `code` or an error out of the browser's request. `None` means it was something else.
fn read_callback(line: &str) -> Option<Result<String, String>> {
    let path = line.strip_prefix("GET ")?.split(' ').next()?;
    let link = reqwest::Url::parse("http://127.0.0.1").ok()?.join(path).ok()?;
    if link.path() != "/callback" {
        return None;
    }
    let get = |key| link.query_pairs().find(|(k, _)| k == key).map(|(_, v)| v.into_owned());
    match (get("code"), get("error_description").or(get("error"))) {
        (Some(code), _) => Some(Ok(code)),
        (_, Some(problem)) => Some(Err(problem)),
        _ => None,
    }
}

/// The page the browser shows after signing in. Everything it needs travels inside it.
fn landing(worked: bool) -> String {
    use base64::engine::general_purpose::STANDARD;
    let (title, text, by) = match (crate::words::portuguese(), worked) {
        (false, true) => ("You’re in.", "Moonwalk is awake. You can close this tab.", "Moonwalk, made by DotMoon"),
        (false, false) => ("That didn’t work.", "Go back to Moonwalk and try again.", "Moonwalk, made by DotMoon"),
        (true, true) => ("Pronto, entrou.", "O Moonwalk acordou. Pode fechar esta aba.", "Moonwalk, feito pela DotMoon"),
        (true, false) => ("Não deu certo.", "Volte para o Moonwalk e tente de novo.", "Moonwalk, feito pela DotMoon"),
    };
    include_str!("../ui/landing.html")
        .replace("/*MOON*/", &include_str!("../ui/moon.js").replace("export ", ""))
        .replace("{{surface}}", &STANDARD.encode(include_bytes!("../ui/moon.webp")))
        .replace("{{font}}", &STANDARD.encode(include_bytes!("../ui/hanken-latin.woff2")))
        .replace("{{state}}", if worked { "in" } else { "out" })
        .replace("{{lang}}", if crate::words::portuguese() { "pt-BR" } else { "en" })
        .replace("{{title}}", title)
        .replace("{{text}}", text)
        .replace("{{by}}", by)
}

/// Fetches a file, telling how far it is from 0 to 1.
#[cfg(any(windows, test))]
async fn fetch(http: &reqwest::Client, address: &str, tell: impl Fn(f64)) -> Result<Vec<u8>, String> {
    tell(0.);
    let mut answer = http.get(address).timeout(Duration::from_secs(900)).send().await.and_then(|r| r.error_for_status()).map_err(|_| OFFLINE)?;
    // Not every server says how much is coming.
    let all = answer.content_length().unwrap_or(16_000_000).max(1) as f64;
    let (mut file, mut told) = (Vec::new(), 0.);
    while let Some(more) = answer.chunk().await.map_err(|_| OFFLINE)? {
        file.extend_from_slice(&more);
        let part = (file.len() as f64 / all).min(1.);
        if part - told >= 0.01 || part == 1. && told < 1. { told = part; tell(part) }
    }
    Ok(file)
}

async fn wait_for_code(listener: TcpListener) -> Result<String, String> {
    loop {
        let Ok((mut stream, _)) = listener.accept().await else { continue };
        let mut buffer = vec![0u8; 8192];
        let Ok(Ok(n)) = tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buffer)).await else { continue };
        let answer = String::from_utf8_lossy(&buffer[..n]).lines().next().and_then(read_callback);
        let (status, page) = match &answer {
            Some(answer) => ("200 OK", landing(answer.is_ok())),
            None => ("404 Not Found", String::new()),
        };
        let _ = stream
            .write_all(format!("HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{page}", page.len()).as_bytes())
            .await;
        let _ = stream.shutdown().await;
        if let Some(answer) = answer {
            return answer;
        }
    }
}

/// Writes a file only this user may read.
fn keep_private(file: &std::path::Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut how = std::fs::OpenOptions::new();
    how.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut how, 0o600);
    std::io::Write::write_all(&mut how.open(file)?, bytes)
}

#[cfg(test)]
mod tests {
    #[tokio::test]
    async fn tells_how_far_a_download_is() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let door = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let (file, address) = (vec![7u8; 300_000], format!("http://{}/", door.local_addr().unwrap()));
        let sent = file.clone();
        tokio::spawn(async move {
            while let Ok((mut line, _)) = door.accept().await {
                let _ = line.read(&mut [0; 2048]).await;
                let _ = line.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", sent.len()).as_bytes()).await;
                for piece in sent.chunks(30_000) { let _ = line.write_all(piece).await; }
            }
        });
        let told = Mutex::new(Vec::new());
        let got = fetch(&reqwest::Client::new(), &address, |part| told.lock().unwrap().push(part)).await.unwrap();
        let told = told.into_inner().unwrap();
        assert_eq!(got, file);
        assert!(told[0] == 0. && told.last() == Some(&1.) && told.windows(2).all(|w| w[0] < w[1]) && told.len() > 2, "{told:?}");
    }

    use super::*;

    #[tokio::test]
    async fn can_open_a_locked_line() {
        // Nobody answers here. It only has to try, instead of falling over for want of a lock.
        assert!(tokio_tungstenite::connect_async("wss://127.0.0.1:9/").await.is_err());
        let door = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = door.local_addr().unwrap().port();
        let (_, met) = tokio::join!(async { drop(door.accept().await) }, tokio_tungstenite::connect_async(format!("wss://127.0.0.1:{port}/")));
        assert!(met.is_err());
    }

    #[test]
    fn reads_the_browser_callback() {
        assert_eq!(read_callback("GET /callback?code=a%2Bb HTTP/1.1"), Some(Ok("a+b".into())));
        assert_eq!(read_callback("GET /callback?error=x&error_description=Not+you HTTP/1.1"), Some(Err("Not you".into())));
        assert_eq!(read_callback("GET /favicon.ico HTTP/1.1"), None);
        assert_eq!(read_callback("GET /callback HTTP/1.1"), None);
        assert_eq!(read_callback("nonsense"), None);
    }

    #[test]
    fn the_landing_page_is_whole() {
        for page in [landing(true), landing(false)] {
            assert!(!page.contains("{{") && !page.contains("/*MOON*/") && page.contains("const MOON") && !page.contains("\nexport "));
        }
    }

    #[test]
    fn reads_a_session() {
        let s = read_session(&json!({ "access_token": "a", "refresh_token": "r", "expires_in": 3600, "user": { "email": "n@x.y", "user_metadata": { "full_name": "Neil Armstrong" } } })).unwrap();
        assert_eq!((s.user.name.as_str(), s.user.email.as_str()), ("Neil", "n@x.y"));
        assert!(read_session(&json!({})).is_none());
    }
}
