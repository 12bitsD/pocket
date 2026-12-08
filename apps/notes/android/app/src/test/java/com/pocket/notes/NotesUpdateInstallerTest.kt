package com.pocket.notes

import org.junit.Assert.assertEquals
import org.junit.Test

class NotesUpdateInstallerTest {
    @Test
    fun sanitizeVersionStripsUnsafePathChars() {
        assertEquals("0.1.0", AppUpdateInstaller.sanitizeVersion("0.1.0"))
        assertEquals(
            "0.2.0-rc.1",
            AppUpdateInstaller.sanitizeVersion("../0.2.0-rc.1/")
        )
        assertEquals("latest", AppUpdateInstaller.sanitizeVersion("///"))
    }

    @Test
    fun sanitizeVersionHandlesReleaseSemver() {
        assertEquals("0.2.0", AppUpdateInstaller.sanitizeVersion(" 0.2.0 "))
        assertEquals(
            "latest",
            AppUpdateInstaller.sanitizeVersion("...")
        )
    }
}
