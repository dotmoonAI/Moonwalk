//! Sign-in and the Moonwalk server. No secret lives in the app: the AI and voice keys stay on the server.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{path::PathBuf, sync::Mutex, time::Duration, time::Instant};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::Notify,
};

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
        // Debug builds can point at a test server. Release builds always use the real one.
        let url = if cfg!(debug_assertions) { std::env::var("MOONWALK_URL").unwrap_or(URL.into()) } else { URL.into() };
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
        if let Some(sealed) = vault::seal(session.refresh.as_bytes()) {
            let _ = std::fs::write(&self.file, sealed);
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
            None => std::fs::read(&self.file).ok().and_then(|b| vault::open(&b)).and_then(|b| String::from_utf8(b).ok()),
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
        getrandom::fill(&mut random).map_err(|_| "Windows gave no random numbers.")?;
        let verifier = URL_SAFE_NO_PAD.encode(random);
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(&verifier));
        crate::desktop::shell_open(&format!(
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

    /// Sends only the user's own words and the notes, never what is on screen. A web page can't write to the memory.
    pub async fn remember(&self, body: &Value) -> Result<Value, String> {
        self.call("remember", |r| r.json(body)).await?.json().await.map_err(|_| OFFLINE.into())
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

/// Encrypts with the user's Windows account.
mod vault {
    use windows::Win32::{Foundation::*, Security::Cryptography::*};

    fn run(data: &[u8], seal: bool) -> Option<Vec<u8>> {
        let input = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut output = CRYPT_INTEGER_BLOB::default();
        unsafe {
            if seal {
                CryptProtectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output).ok()?;
            } else {
                CryptUnprotectData(&input, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut output).ok()?;
            }
            let out = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            LocalFree(Some(HLOCAL(output.pbData as *mut _)));
            Some(out)
        }
    }
    pub fn seal(data: &[u8]) -> Option<Vec<u8>> { run(data, true) }
    pub fn open(data: &[u8]) -> Option<Vec<u8>> { run(data, false) }
}

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn seals_the_saved_token() {
        let sealed = vault::seal(b"secret-token").unwrap();
        assert!(!sealed.windows(6).any(|w| w == b"secret"));
        assert_eq!(vault::open(&sealed).unwrap(), b"secret-token");
        assert!(vault::open(b"rubbish").is_none());
    }
}
