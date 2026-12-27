// Appended to each BoltFFI loader. All calls use the loader's own module and Promise.
let failure;
initialized.then(
    () => { ready = true; },
    error => { failure = { error }; },
);

export function renderConfigured(input, spaced, nodeSpacing, rankSpacing, dark, background, text, fill, border, line) {
    if (failure) throw failure.error;
    if (!ready) throw new Error("Mermaid Wasm not ready. Await initialized before rendering.");
    const now = new Date();
    return renderMermaidConfigured(
        input, spaced, nodeSpacing, rankSpacing, dark, background, text, fill, border, line,
        now.getTime(), -now.getTimezoneOffset(),
    );
}

export function renderMermaid(input) {
    return renderConfigured(input, false, 0, 0, false, "", "", "", "", "");
}

export function renderMermaidClassicTheme(input) {
    return renderMermaid(input);
}

export function renderMermaidWithSpacing(input, nodeSpacing, rankSpacing) {
    return renderConfigured(input, true, nodeSpacing, rankSpacing, false, "", "", "", "", "");
}
