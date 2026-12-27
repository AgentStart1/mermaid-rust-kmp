import com.storyteller_f.mermaid_kmp.FfiException
import com.storyteller_f.mermaid_kmp.renderMermaid
import com.storyteller_f.mermaid_kmp.renderMermaidClassicTheme
import com.storyteller_f.mermaid_kmp.renderMermaidWithSpacing
import com.storyteller_f.mermaid_kmp.MermaidTheme
import com.storyteller_f.mermaid_kmp.renderMermaidWithTheme
import com.storyteller_f.mermaid_kmp.renderMermaidWithSpacingAndTheme
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFailsWith

class MermaidDesktopTest {
    private val diagram = "flowchart LR\n A[Start] --> B[Finish]"
    private val implicitDiagram = "sequenceDiagram\nparticipant Alice\nparticipant Bob\nAlice->>John: Hello"

    private val invalidDiagram = implicitDiagram + "\ndeactivate Bob"

    @Test fun renderDefault() = assertSvg(renderMermaid(diagram))
    @Test fun renderSpacing() = assertSvg(renderMermaidWithSpacing(diagram, 80f, 100f))
    @Test fun renderClassicTheme() = assertSvg(renderMermaidClassicTheme(diagram))

    @Test fun renderDefaultRecoversAfterError() = assertRecoversAfterError(::renderMermaid)

    @Test fun renderSpacingRecoversAfterError() =
        assertRecoversAfterError { renderMermaidWithSpacing(it, 80f, 100f) }

    @Test fun renderClassicThemeRecoversAfterError() =
        assertRecoversAfterError(::renderMermaidClassicTheme)

    @Test fun oldFunctionReferencesAndThemePrecedence() {
        val default = ::renderMermaid
        val classic = ::renderMermaidClassicTheme
        val spaced = ::renderMermaidWithSpacing
        for (src in listOf(diagram, "sequenceDiagram\nA->>B: Hello")) {
            val light = default(src)
            assertEquals(light, classic(src))
            assertEquals(light, renderMermaidWithTheme(src, MermaidTheme.Light))
            assertEquals(light, default("%%{init: {'theme':'dark'}}%%\n" + src))
            val dark = renderMermaidWithTheme(src, MermaidTheme.Dark)
            assertContains(dark, "background-color: #111827")
            assertEquals(dark, renderMermaidWithTheme("%%{init: {'theme':'default'}}%%\n" + src, MermaidTheme.Dark))
            val theme = MermaidTheme.Dark.copy(
                background = "transparent", text = "#eeeeee", fill = "#123456", border = "#ddccbb", line = "#abcdef",
            )
            val svg = renderMermaidWithTheme(src, theme)
            for (color in listOf("transparent", "#eeeeee", "#123456", "#ddccbb", "#abcdef")) assertContains(svg, color)
            assertEquals(light, default(src))
        }
        val wide = spaced(diagram, 80f, 130f)
        assertNotEquals(default(diagram), wide)
        assertEquals(wide, renderMermaidWithSpacingAndTheme(diagram, 80f, 130f, MermaidTheme.Light))
        assertFailsWith<IllegalArgumentException> { MermaidTheme(fill = "transparent") }
    }

    @Test fun themedErrorsAndRecovery() {
        assertRecoversAfterError { renderMermaidWithTheme(it, MermaidTheme.Dark) }
        assertRecoversAfterError { renderMermaidWithSpacingAndTheme(it, 80f, 100f, MermaidTheme.Dark) }
        assertContains(renderMermaid(implicitDiagram), "John")
        val error = assertFailsWith<FfiException> {
            renderMermaid("sequenceDiagram\ncreate participant B\nA->>B: hi\ndeactivate B")
        }
        assertContains(error.message.orEmpty(), "inactive participant (B)")
        val created = renderMermaid("sequenceDiagram\ncreate participant B\nA->>B: hi")
        assertContains(created, "data-from=\"A\" data-to=\"B\"")
        assertFalse("class=\"activation" in created)
    }

    private fun assertRecoversAfterError(render: (String) -> String) {
        val error = assertFailsWith<FfiException> { render(invalidDiagram) }
        assertContains(error.message.orEmpty(), "inactive participant (Bob)")
        assertSvg(render(diagram))
        for (body in listOf(
            "participant A\nactivate B\ndeactivate B",
            "A->>C: hi\nactivate B",
            "A->>C: hi\nactivate B\ndeactivate B",
        )) {
            val missing = assertFailsWith<FfiException> { render("sequenceDiagram\n$body") }
            assertContains(missing.message.orEmpty(), "Unknown activation target 'B'")
            assertContains(render("sequenceDiagram\nactivate B\nA->>B: one\ndeactivate B"), "class=\"activation0\"")
        }
        val syntax = assertFailsWith<FfiException> { render("sequenceDiagram\nA->>B: ok\nnot valid") }
        assertContains(syntax.message.orEmpty(), "Diagram parse error (sequence): unexpected")
        assertSvg(render(diagram))
    }

    private fun assertSvg(svg: String) {
        assertContains(svg, "<svg")
        assertContains(svg, "Start")
        assertContains(svg, "Finish")
    }
}
