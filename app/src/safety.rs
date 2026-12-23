//! What Moonwalk must ask about first. These rules run on the computer, so they hold
//! even if the model forgets, or something on screen tries to talk it round.

use crate::desktop::{Element, Step};

const RISKY: &[&str] = &[
    // English
    "send", "delete", "remove", "erase", "discard", "buy", "pay", "purchase", "order", "checkout", "subscribe", "submit", "publish",
    "post", "tweet", "reply", "transfer", "uninstall", "format", "reset", "unsubscribe", "donate", "sign", "authorize", "install",
    // Portuguese
    "enviar", "excluir", "apagar", "deletar", "remover", "descartar", "comprar", "pagar", "pedido", "finalizar", "assinar", "publicar",
    "postar", "responder", "transferir", "desinstalar", "formatar", "redefinir", "autorizar", "instalar",
];
const SHELLS: &[&str] = &["cmd.exe", "powershell.exe", "pwsh.exe", "windowsterminal.exe", "conhost.exe", "openconsole.exe", "wt.exe", "regedit.exe",
    // Linux
    "gnome-terminal-server", "gnome-terminal", "ptyxis", "kgx", "gnome-console", "konsole", "xterm", "uxterm", "xfce4-terminal", "mate-terminal",
    "lxterminal", "qterminal", "terminator", "tilix", "kitty", "alacritty", "foot", "wezterm-gui", "ghostty", "cosmic-term", "rxvt", "urxvt", "st", "deepin-terminal",
    "terminal", "warp", "hyper",
];

/// Returns the question to ask, or nothing if the step is fine to just do.
pub fn question(step: &Step, element: Option<&Element>, process: &str) -> Option<String> {
    // What happens to their files is said the way it is, not the way the model puts it.
    if step.action == "files" { return crate::manilla::question(step.text.as_deref().unwrap_or("")) }
    if let Some(ask) = step.ask.as_deref().map(str::trim).filter(|a| !a.is_empty()) {
        return Some(ask.chars().take(140).collect());
    }
    let action = step.action.as_str();
    let keys = step.text.as_deref().unwrap_or("").to_lowercase().replace(' ', "");
    if SHELLS.contains(&process) && matches!(action, "type" | "keys") {
        return Some("Type into a command window?".into());
    }
    if action == "keys" && keys.split('+').any(|k| matches!(k, "win" | "super" | "meta")) {
        return Some(format!("Press {keys}?"));
    }
    if action == "keys" && matches!(keys.as_str(), "shift+delete" | "shift+del" | "ctrl+enter" | "alt+f4" | "cmd+enter" | "cmd+q" | "cmd+backspace" | "cmd+delete") {
        return Some(format!("Press {keys}?"));
    }
    if action.ends_with("click") {
        if let Some(e) = element {
            let risky = e.role != "text" && e.name.to_lowercase().split(|c: char| !c.is_alphanumeric()).any(|w| RISKY.contains(&w));
            if risky {
                return Some(format!("Press “{}”?", e.name));
            }
        }
    }
    None
}

/// These settle something. They wait until you are done talking.
const FINAL: &[&str] = &[
    "ok", "yes", "confirm", "close", "quit", "exit", "save", "apply", "accept", "allow", "agree", "continue", "finish", "done", "call", "replace", "overwrite", "move", "archive", "restart", "shut", "log",
    "like", "follow", "unfollow", "subscribe", "unsubscribe", "join", "leave", "share", "reply", "comment", "react", "vote", "book", "reserve", "order", "install", "uninstall", "reset", "sign", "decline", "reject", "block", "report", "start", "stop", "end", "record",
    "sim", "confirmar", "fechar", "sair", "salvar", "guardar", "aplicar", "aceitar", "permitir", "concordo", "concordar", "continuar", "concluir", "concluído", "ligar", "substituir", "mover", "arquivar", "reiniciar", "desligar",
    "curtir", "seguir", "inscrever", "participar", "compartilhar", "partilhar", "responder", "comentar", "reagir", "votar", "reservar", "pedir", "instalar", "desinstalar", "redefinir", "assinar", "recusar", "rejeitar", "bloquear", "denunciar", "iniciar", "parar", "encerrar", "gravar",
];

/// What it may already do while you are still talking: go places, press what is easy to take back, and fill boxes it can fill again.
/// Nothing that settles something, sends keys, has no name to judge it by, or needs a question first.
pub fn early(step: &Step, element: Option<&Element>, process: &str) -> bool {
    question(step, element, process).is_none() && match step.action.as_str() {
        "open" | "focus" | "scroll" | "look" | "wait" => true,
        "click" => element.is_some_and(|e| matches!(e.role, "edit" | "combobox") || !e.name.trim().is_empty() && !e.name.to_lowercase().split(|c: char| !c.is_alphanumeric()).any(|w| FINAL.contains(&w))),
        "type" => element.is_some(),
        _ => false,
    }
}

/// Picks the installed app a spoken name means.
pub fn best_app(apps: &[(String, String)], wanted: &str) -> Option<(String, String)> {
    let wanted = wanted.trim().to_lowercase();
    if wanted.is_empty() {
        return None;
    }
    let rank = |name: &str| {
        let name = name.to_lowercase();
        if name == wanted { Some(0) }
        else if name.starts_with(&wanted) { Some(1) }
        else if name.split_whitespace().any(|w| w == wanted) { Some(2) }
        else if name.contains(&wanted) { Some(3) }
        else { None }
    };
    apps.iter()
        .filter(|(name, _)| !name.to_lowercase().contains("uninstall"))
        .filter_map(|app| rank(&app.0).map(|r| (r, app.0.len(), app)))
        .min_by_key(|(r, len, _)| (*r, *len))
        .map(|(_, _, app)| app.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn step(action: &str, text: &str) -> Step {
        Step { action: action.into(), text: Some(text.into()), ..Default::default() }
    }
    fn button(name: &str) -> Element {
        Element { role: "button", name: name.into(), ..Default::default() }
    }

    #[test]
    fn asks_before_things_you_cannot_undo() {
        for name in ["Send", "Delete forever", "Pay now", "Enviar", "Excluir conversa"] {
            assert!(question(&step("click", ""), Some(&button(name)), "app.exe").is_some(), "{name}");
        }
        for name in ["Save", "Next", "Sender details", "Settings"] {
            assert!(question(&step("click", ""), Some(&button(name)), "app.exe").is_none(), "{name}");
        }
    }

    #[test]
    fn asks_before_command_windows_and_windows_keys() {
        assert!(question(&step("type", "dir"), None, "powershell.exe").is_some());
        assert!(question(&step("keys", "Win + R"), None, "notepad.exe").is_some());
        assert!(question(&step("type", "hi"), None, "notepad.exe").is_none());
        assert!(question(&step("keys", "ctrl+s"), None, "notepad.exe").is_none());
    }

    #[test]
    fn changes_nothing_while_you_are_still_talking() {
        let link = |name: &str| Element { role: "link", name: name.into(), ..Default::default() };
        assert!(early(&step("open", "Spotify"), None, "app.exe"));
        assert!(early(&step("click", ""), Some(&link("Inbox")), "app.exe"));
        assert!(early(&step("click", ""), Some(&button("Next page")), "app.exe"));
        assert!(early(&step("type", "jazz"), Some(&Element { role: "edit", ..Default::default() }), "app.exe"));
        for (s, e) in [(step("click", ""), Some(button("Like"))), (step("click", ""), Some(button("Salvar como"))), (step("click", ""), Some(button("")),), (step("click", ""), Some(link("Unsubscribe"))), (step("click", ""), None), (step("type", "hi"), None), (step("keys", "enter"), None)] {
            assert!(!early(&s, e.as_ref(), "app.exe"), "{s:?}");
        }
    }

    #[test]
    fn asks_about_their_files_the_way_it_is() {
        let files = |text: &str, ask: Option<&str>| question(&Step { action: "files".into(), text: Some(text.into()), ask: ask.map(Into::into), ..Default::default() }, None, "x");
        let away = r#"throw_away {"paths":["Documents/thesis.docx"]}"#;
        assert_eq!(files(away, None).as_deref(), Some("Throw away thesis.docx?"));
        assert_eq!(files(away, Some("Make it pretty?")).as_deref(), Some("Throw away thesis.docx?"));
        assert_eq!(files("look", None), None);
        // Never while they are still talking.
        assert!(!early(&step("files", "look"), None, "x"));
    }

    #[test]
    fn the_model_can_ask_too() {
        let s = Step { action: "click".into(), ask: Some("Send it to Bea?".into()), ..Default::default() };
        assert_eq!(question(&s, None, "x").as_deref(), Some("Send it to Bea?"));
    }

    #[test]
    fn finds_the_app_you_meant() {
        let apps: Vec<_> = ["Uninstall Discord", "Discord", "Microsoft Edge", "Notepad++", "Notepad"].iter().map(|n| (n.to_string(), n.to_string())).collect();
        assert_eq!(best_app(&apps, "discord").unwrap().0, "Discord");
        assert_eq!(best_app(&apps, "edge").unwrap().0, "Microsoft Edge");
        assert_eq!(best_app(&apps, "notepad").unwrap().0, "Notepad");
        assert!(best_app(&apps, "photoshop").is_none());
        assert!(best_app(&apps, " ").is_none());
    }
}
