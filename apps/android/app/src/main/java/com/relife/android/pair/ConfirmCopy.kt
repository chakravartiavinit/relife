package com.relife.android.pair

/** What the "are you sure" dialog says before this phone pairs with `server` (an origin like `https://host:3030`). */
data class ConfirmCopy(val title: String, val text: String, val button: String)

/**
 * A scanned code can come from anyone, so the host is always shown first. Plain `http://` (a private network) also
 * says what that means; a typed https address is not asked about, because the person just typed it.
 */
fun confirmCopy(server: String, appName: String): ConfirmCopy {
    val host = server.substringAfter("://")
    return if (server.startsWith("https://")) {
        ConfirmCopy(
            title = "Connect to $host?",
            text = "This phone will send your health summaries to $host. Only continue if you started this from your own $appName.",
            button = "Connect",
        )
    } else {
        ConfirmCopy(
            title = "Not encrypted",
            text = "$host doesn't use HTTPS, so what you send could be read by others on this network. Only continue on a network you trust.",
            button = "Continue anyway",
        )
    }
}
