package com.dotmoon.moonwalk

/**
 * What Moonwalk must ask about first. These rules run on the phone, so they hold
 * even if the model forgets, or something on screen tries to talk it round.
 */
object Safety {
    private val risky = setOf(
        // English
        "send", "delete", "remove", "erase", "discard", "buy", "pay", "purchase", "order", "checkout", "subscribe", "submit", "publish",
        "post", "tweet", "reply", "transfer", "uninstall", "format", "reset", "unsubscribe", "donate", "sign", "authorize", "install",
        "call", "allow",
        // Portuguese
        "enviar", "excluir", "apagar", "deletar", "remover", "descartar", "comprar", "pagar", "pedido", "finalizar", "assinar", "publicar",
        "postar", "responder", "transferir", "desinstalar", "formatar", "redefinir", "autorizar", "instalar", "ligar", "permitir",
    )
    /** The windows that ask whether an app may do something. */
    private val gates = listOf("permissioncontroller", "packageinstaller")
    private val links = setOf("https", "http", "tel", "sms", "smsto", "mailto", "geo")

    private fun words(text: String) = text.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }

    fun isEnter(step: Step) = step.action == "keys" && step.text?.trim()?.lowercase() == "enter"
    /** Whether a box with this name is for looking things up, where enter changes nothing. */
    fun looksUp(box: String) = words(box.replace(Regex("(?<=\\p{Ll})(?=\\p{Lu})"), " ")).any { it in setOf("search", "find", "url", "address", "query", "omnibox", "pesquisar", "pesquise", "pesquisa", "buscar", "busca", "procurar", "endereço") }

    /** Returns the question to ask, or nothing if the step is fine to just do. */
    fun question(step: Step, element: Element?, app: String, enter: String = ""): String? {
        // Looking something up changes nothing, even when the model would rather ask.
        if (isEnter(step) && enter == "search") return null
        step.ask?.trim()?.takeIf { it.isNotEmpty() }?.let { return it.take(140) }
        // In a chat the enter key can be a send button, too.
        if (isEnter(step)) return when (enter) { "send" -> "Send it?"; else -> "Press Enter?" }
        val presses = step.action in setOf("click", "double_click", "long_press", "drag")
        if (!presses) return null
        if (gates.any { it in app }) return if (element == null) "Answer this permission question?" else "Press “${element.name}”?"
        if (element == null || element.role == "text") return null
        // A row in a list is named after everything in it, so only its title counts.
        val title = if (element.role in setOf("listitem", "item")) element.name.substringBefore(", ") else element.name
        return if (words(title).any { it in risky }) "Press “$title”?" else null
    }

    /** These settle something. They wait until you are done talking. */
    private val final = setOf(
        "ok", "yes", "confirm", "close", "quit", "exit", "save", "apply", "accept", "allow", "agree", "continue", "finish", "done", "call", "replace", "overwrite", "move", "archive", "restart", "shut", "log",
        "like", "follow", "unfollow", "subscribe", "unsubscribe", "join", "leave", "share", "reply", "comment", "react", "vote", "book", "reserve", "order", "install", "uninstall", "reset", "sign", "decline", "reject", "block", "report", "start", "stop", "end", "record",
        "sim", "confirmar", "fechar", "sair", "salvar", "guardar", "aplicar", "aceitar", "permitir", "concordo", "concordar", "continuar", "concluir", "concluído", "ligar", "substituir", "mover", "arquivar", "reiniciar", "desligar",
        "curtir", "seguir", "inscrever", "participar", "compartilhar", "partilhar", "responder", "comentar", "reagir", "votar", "reservar", "pedir", "instalar", "desinstalar", "redefinir", "assinar", "recusar", "rejeitar", "bloquear", "denunciar", "iniciar", "parar", "encerrar", "gravar",
    )

    /**
     * What it may already do while you are still talking: go places, press what is easy to take back, and fill boxes it can fill again.
     * Nothing that settles something, uses keys, has no name to judge it by, or needs a question first.
     */
    fun early(step: Step, element: Element?, app: String) = question(step, element, app) == null && when (step.action) {
        "open", "scroll", "look", "wait" -> true
        "click" -> element != null && (element.role in setOf("edit", "combobox") || element.name.isNotBlank() && words(element.name).none { it in final })
        "type" -> element != null
        else -> false
    }

    /** An address it may open, or null when it is not one. These only ever get things ready. */
    fun link(text: String): String? {
        val scheme = text.trim().substringBefore(':', "").lowercase()
        return text.trim().takeIf { scheme in links && !it.any(Char::isWhitespace) }
    }

    /** Picks the installed app a spoken name means. */
    fun <T> bestApp(apps: List<Pair<String, T>>, wanted: String): Pair<String, T>? {
        val name = wanted.trim().lowercase()
        if (name.isEmpty()) return null
        fun rank(app: String) = when {
            app == name -> 0
            app.startsWith(name) -> 1
            name in app.split(Regex("\\s+")) -> 2
            name in app -> 3
            else -> null
        }
        return apps.mapNotNull { app -> rank(app.first.lowercase())?.let { it to app } }
            .minWithOrNull(compareBy({ it.first }, { it.second.first.length }))?.second
    }
}
