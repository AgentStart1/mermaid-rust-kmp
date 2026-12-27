// Public KMP facade; keep signatures compatible with published clients.

package com.storyteller_f.mermaid_kmp

class FfiException(val code: kotlin.Int, message: kotlin.String) : kotlin.Exception(message)

sealed class BoltFFIResult<out T, out E> {
    data class Ok<T>(val value: T) : BoltFFIResult<T, kotlin.Nothing>()
    data class Err<E>(val error: E) : BoltFFIResult<kotlin.Nothing, E>()

    val isSuccess: kotlin.Boolean get() = this is Ok
    val isFailure: kotlin.Boolean get() = this is Err

    fun getOrThrow(): T = when (this) {
        is Ok -> value
        is Err -> throw when (error) {
            is kotlin.Throwable -> error
            else -> FfiException(-1, error.toString())
        }
    }

    fun getOrNull(): T? = when (this) {
        is Ok -> value
        is Err -> null
    }

    fun exceptionOrNull(): kotlin.Throwable? = when (this) {
        is Ok -> null
        is Err -> when (error) {
            is kotlin.Throwable -> error
            else -> FfiException(-1, error.toString())
        }
    }

    inline fun <R> fold(onSuccess: (T) -> R, onFailure: (E) -> R): R = when (this) {
        is Ok -> onSuccess(value)
        is Err -> onFailure(error)
    }
}

expect fun renderMermaid(input: String): String

expect fun renderMermaidWithSpacing(input: String, nodeSpacing: Float, rankSpacing: Float): String

expect fun renderMermaidClassicTheme(input: String): String

enum class MermaidPreset { Light, Dark }

/** Null colors inherit the preset. Only the background can also be "transparent". */
data class MermaidTheme(
    val preset: MermaidPreset = MermaidPreset.Light,
    val background: String? = null,
    val text: String? = null,
    val fill: String? = null,
    val border: String? = null,
    val line: String? = null,
) {
    init {
        val rgb = Regex("#[0-9a-fA-F]{6}")
        require(background == null || background == "transparent" || rgb.matches(background)) {
            "Expected #RRGGBB or transparent background"
        }
        require(listOfNotNull(text, fill, border, line).all(rgb::matches)) { "Expected #RRGGBB color" }
    }

    companion object {
        val Light = MermaidTheme()
        val Dark = MermaidTheme(MermaidPreset.Dark)
    }
}

fun renderMermaidWithTheme(input: String, theme: MermaidTheme): String =
    renderConfigured(input, false, 0f, 0f, theme)

fun renderMermaidWithSpacingAndTheme(
    input: String, nodeSpacing: Float, rankSpacing: Float, theme: MermaidTheme,
): String = renderConfigured(input, true, nodeSpacing, rankSpacing, theme)

internal expect fun renderConfigured(
    input: String, spaced: Boolean, nodeSpacing: Float, rankSpacing: Float, theme: MermaidTheme,
): String
