package com.relife.android

import com.relife.android.pair.confirmCopy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ConfirmCopyTest {
    @Test fun anHttpsCodeNamesItsHostBeforePairing() {
        val copy = confirmCopy("https://attacker.example", "ReLife")
        assertEquals("Connect to attacker.example?", copy.title)
        assertTrue(copy.text.contains("attacker.example"))
        assertFalse(copy.title.contains("encrypted", ignoreCase = true))
        assertEquals("Connect", copy.button)
    }

    @Test fun plainHttpStillWarnsAboutEncryption() {
        val copy = confirmCopy("http://192.168.1.20:3030", "ReLife")
        assertEquals("Not encrypted", copy.title)
        assertTrue(copy.text.contains("192.168.1.20:3030"))
        assertEquals("Continue anyway", copy.button)
    }
}
