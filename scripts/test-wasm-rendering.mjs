import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const pkg = resolve(process.argv[2] ?? "mermaid-ffi/dist/wasm/pkg");
const wasmBytes = readFileSync(resolve(pkg, "mermaid_ffi_bg.wasm"));
assert.deepEqual(WebAssembly.Module.imports(new WebAssembly.Module(wasmBytes)), []);
const api = await import(pathToFileURL(resolve(pkg, "node.js")));
await api.initialized;
const implicitInput = "sequenceDiagram\nparticipant Alice\nparticipant Bob\nAlice->>John: Hello";
const invalidInput = implicitInput + "\ndeactivate Bob";
for (const [name, options] of [
    ["renderMermaid", []],
    ["renderMermaidWithSpacing", [50, 70]],
    ["renderMermaidClassicTheme", []],
]) {
    assert.throws(() => api[name](invalidInput, ...options), /inactive participant \(Bob\)/, name);
    assert.match(api[name]("graph TD; A-->B", ...options), /<svg[\s>]/, name);
}
for (const input of ["graph TD; A[Alpha]-->B[Beta]", "sequenceDiagram\n participant A as Alpha\n participant B as Beta\n A->>B: Hello"]) {
    for (const [name, args] of [
        ["renderMermaid", [input]],
        ["renderMermaidWithSpacing", [input, 50, 70]],
        ["renderMermaidClassicTheme", [input]],
    ]) {
        const svg = api[name](...args);
        assert.match(svg, /<svg[\s>]/, name);
        assert.match(svg, /Alpha/, name);
        assert.match(svg, /Beta/, name);
    }
}
console.log("Wasm: three rendering APIs passed for flowchart and sequence diagrams");

const flow = "flowchart TD\nA-->|Yes|B\nA-->C";
const seq = "sequenceDiagram\nA->>B: Hello";
const custom = ["transparent", "#ffeedd", "#123456", "#ddecff", "#adcdef"];
const themed = (src, dark, colors = [], spacing) => api.renderConfigured(
    src, !!spacing, ...(spacing ?? [0, 0]), dark, ...custom.map((_, i) => colors[i] ?? ""),
);
const viewport = svg => svg.match(/viewBox="([^"]+)"/)[1].split(" ").map(Number);
for (const input of [flow, seq]) {
    const light = api.renderMermaid(input);
    const dark = themed(input, true);
    assert.equal(themed(input, false), light);
    assert.equal(api.renderMermaidClassicTheme(input), light);
    assert.match(light, /^<svg [^>]*background-color: white/);
    assert.match(dark, /^<svg [^>]*background-color: #111827/);
    assert.notEqual(light.split("<style>")[1], dark.split("<style>")[1]);
    for (const preset of [true, false]) {
        const all = themed(input, preset, custom);
        assert.match(all, /^<svg [^>]*background-color: transparent/);
        for (const [i, color] of custom.entries()) {
            const single = themed(input, preset, { [i]: color });
            assert.ok(single.includes(color) && all.includes(color), color);
        }
        if (input === flow) {
            assert.match(all, /\.marker\{fill:#adcdef/);
            assert.match(all, /\.edgeLabel p,[^{]+\{background-color:#123456!important/);
            assert.match(all, /\.edgeLabel rect.background \{fill:#123456!important;opacity:1/);
        } else {
            assert.match(all, /\.actor\{stroke:#ddecff;fill:#123456/);
            assert.match(all, /\.messageText\{fill:#ffeedd/);
            assert.match(all, /\.actor-line\{stroke:#adcdef/);
            assert.match(all, /arrowhead"\] path\{fill:#adcdef/);
        }
    }
    assert.equal(themed(input, false), light);
}
assert.throws(() => themed(flow, true, ["red;"]), /#RRGGBB/);
const opposite = "%%{init: {'theme':'light','themeVariables':{'mainBkg':'#badbad'},'flowchart':{'nodeSpacing':9,'rankSpacing':8}}}%%\n";
const configured = themed(opposite + flow, true, ["#123123", "", "#456456"], [90, 130]);
assert.match(configured, /^<svg [^>]*background-color: #123123/);
assert.match(configured, /\.edgeLabel p,[^{]+\{background-color:#123123!important/);
assert.match(configured, /fill:#456456/);
assert.doesNotMatch(configured, /#badbad/);
assert.deepEqual(viewport(configured), viewport(api.renderMermaidWithSpacing(flow, 90, 130)));
assert.ok(viewport(api.renderMermaidWithSpacing(flow, 90, 0))[2] > viewport(api.renderMermaidWithSpacing(flow, 0, 0))[2]);
assert.ok(viewport(api.renderMermaidWithSpacing(flow, 0, 130))[3] > viewport(api.renderMermaidWithSpacing(flow, 0, 0))[3]);
assert.equal(api.renderMermaid("---\nconfig:\n  theme: dark\n---\n" + flow), api.renderMermaid(flow));
assert.equal(themed("%%{init: {'theme':'default'}}%%\n" + flow, true), themed(flow, true));

function geometry(svg) {
    const columns = [...svg.matchAll(/<line [^>]*x1="([\d.]+)"[^>]*class="actor-line[^>]*name="([^"]+)"/g)]
        .map(([, x, id]) => [Number(x), id]).sort(([x], [y]) => x-y);
    const messages = [...svg.matchAll(/<line [^>]*y1="([\d.]+)"[^>]*class="messageLine/g)].map(m => +m[1]);
    const ends = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)"[^>]*width="([\d.]+)" height="([\d.]+)" class="activation/g)]
        .map(([, x, y, w, h]) => [columns.find(([cx]) => Math.abs(cx - x - w/2) < 12)[1], +y + +h]);
    return { ids: columns.map(c => c[1]), messages, ends: ends.sort() };
}
for (const render of [api.renderMermaid, api.renderMermaidClassicTheme,
    s => api.renderMermaidWithSpacing(s, 50, 70), s => themed(s, true), s => themed(s, false, custom, [50,70])]) {
    const sequence = body => render("sequenceDiagram\n" + body);
    // The target must exist in the completed model, even for an unclosed activation.
    for (const base of ["participant A", "A->>C: hi", "participant A as B"]) {
        for (const end of ["", "\ndeactivate B"]) {
            assert.throws(() => sequence(base + "\nactivate B" + end), /Unknown activation target 'B'/);
            assert.deepEqual(geometry(sequence("A->>B: recovered")).ids, ["A", "B"]);
        }
    }
    assert.throws(() => sequence("participant A\nactivate A\nactivate Missing"), /Unknown activation target 'Missing'/);
    assert.throws(() => sequence("A->>B: ok\nnot valid"), /Diagram parse error \(sequence\): unexpected/);
    // Later declarations, messages and explicit creation can all establish B.
    for (const [body, ids] of [
        ["actor B as Bob\nparticipant A\nB->>A: test", ["B", "A"]],
        ["A->>B: one", ["A", "B"]],
        ["create participant B\nA->>B: hi", ["B", "A"]],
    ]) {
        const svg = sequence("activate B\n" + body + "\ndeactivate B");
        const { ids: actual, ends, messages } = geometry(svg);
        assert.deepEqual(actual, ids);
        assert.equal(messages.length, 1);
        assert.deepEqual(ends.map(([id]) => id), ["B"]);
        if (body.startsWith("actor ")) assert.match(svg, />Bob</);
    }
    const inactive = (body, id) => assert.throws(() => sequence(body),
        new RegExp("inactive participant \\(" + id + "\\)"));
    // Mermaid 11.12.2 stops the sender, even when the receiver is active too.
    const start = "activate A\nactivate B\nA-->>-B: hi\n";
    const later = start + "A->>B: later\n";
    inactive(later + "deactivate A\ndeactivate B", "A");
    const first = geometry(sequence(later + "deactivate B"));
    assert.deepEqual(first.ends, [["A", first.messages[0]], ["B", first.messages[1]]]);
    const reply = "A->>+B: hi\nB-->>-A: bye\nA->>B: later";
    inactive(reply + "\ndeactivate B", "B");
    const answered = geometry(sequence(reply));
    assert.equal(answered.messages.length, 3);
    assert.deepEqual(answered.ends, [["B", answered.messages[1]]]);
    const two = start + "B-->>-A: later";
    const order = geometry(sequence(two));
    assert.deepEqual(order.ends, [["A", order.messages[0]], ["B", order.messages[1]]]);
    assert.deepEqual(geometry(sequence(two + "\nA->>B: third")).ends, order.ends);
    inactive("A-->>-B: bye", "A");
    inactive("A->>+B: hi\nA-->>-B: bye", "A");
    const declared = "participant A\nparticipant B\n";
    assert.deepEqual(geometry(sequence(declared + "A->>+B: hi")).ids, ["A", "B"]);
    inactive(declared + "A-->>-B: bye", "A");
    const paired = geometry(sequence(declared + "A->>+B: hi\nB-->>-A: bye"));
    assert.deepEqual(paired.ends, [["B", paired.messages[1]]]);
    const create = "create participant B\nA->>B: hi";
    inactive("deactivate B\n" + create, "B");
    inactive(create + "\ndeactivate B", "B");
    const created = sequence(create);
    assert.deepEqual(geometry(created).ids, ["B", "A"]);
    assert.match(created, /data-from="A" data-to="B"/);
    assert.deepEqual(geometry(sequence("participant A\n" + create)).ids, ["A", "B"]);
    for (const description of ["activate C\ndeactivate B", "example: deactivate B", "deactivate X", "deactivate B"]) {
        const body = "accDescr {\n" + description + "\n}\nA->>B: hi";
        inactive(body + "\ndeactivate B", "B");
        const svg = sequence(body);
        assert.ok(svg.includes(description));
        assert.deepEqual(geometry(svg).ids, ["A", "B"]);
        assert.deepEqual(geometry(svg).ends, []);
    }
    inactive("deactivate B", "B");
    inactive("activate B;deactivate B;deactivate B", "B");
    inactive("A->>B: hi\nactivate B %% start\ndeactivate B\ndeactivate B", "B");
    inactive("participant A\r\ndeactivate B\r\n%% skip\r\nA->>John: hi", "B");
    const note = "A->>B: A-->>-B\nNote over B: deactivate X";
    inactive(note + "\ndeactivate B", "B");
    const payload = sequence(note);
    assert.match(payload, />A-->>-B<\/text>/);
    assert.match(payload, />deactivate X<\/tspan>/);
    assert.match(payload, /class="messageLine0"/);
    assert.deepEqual(geometry(sequence("participant A as Alice\nactivate Alice\nAlice->>A: hi\ndeactivate Alice")).ids, ["A", "Alice"]);
    assert.throws(() => sequence("A->>B: ok\ndeactivate B\nnot valid"));
    assert.throws(() => render(""));
    assert.deepEqual(geometry(render(implicitInput)).ids, ["Alice", "Bob", "John"]);
}

const gantt = "gantt\ndateFormat MM-DD\naxisFormat %Y-%m-%d\nOne :01-01, 4d";
const fixed = src => api.renderMermaidConfigured(src, false, 0, 0, false, "", "", "", "", "",
    Date.UTC(2025, 11, 31, 19), 480);
const dated = fixed(gantt);
assert.match(dated, />2026-01-01</);
assert.match(dated, /<line x1="[1-9]\d*"[^>]+class="today"/);
assert.doesNotMatch(fixed(gantt.replace("One :", "todayMarker off\nOne :")), /class="today"/);
assert.equal(api.renderMermaid("gitGraph\n commit"), api.renderMermaid("gitGraph\n commit"));
console.log("Wasm themes, spacing, strict errors, sequence activation endpoints and clock passed");

const emphasized = themed(flow + "\nstyle A fill:#abc123\nlinkStyle 0 stroke:#123abc", true, custom);
assert.match(emphasized, /style="fill:#abc123 !important/);
assert.match(emphasized, /style="stroke:#123abc/);
for (const src of [flow, seq]) {
    const svg = themed(src, true, custom);
    const refs = [...svg.matchAll(/marker-end="url\(#([^)]+)\)"/g)];
    assert.ok(refs.length);
    for (const [, id] of refs) assert.ok(svg.includes('id="' + id + '"'));
}
const fullDate = gantt.replace("MM-DD", "YYYY-MM-DD").replace(":01-01", ":2026-01-01");
assert.equal(fixed(fullDate), dated);
const originalFetch = globalThis.fetch;
try {
    let requests = 0;
    let respond;
    globalThis.fetch = () => {
        requests++;
        return new Promise(resolve => { respond = resolve; });
    };
    const web = await import(pathToFileURL(resolve(pkg, "web.js")));
    assert.throws(() => web.renderMermaid(flow), /not ready/);
    respond(new Response(wasmBytes, { headers: { "Content-Type": "application/wasm" } }));
    await Promise.all([web.initialized, web.initialized]);
    assert.equal(requests, 1);
    assert.equal(web.renderMermaid(flow), api.renderMermaid(flow));
    const failed = await import(pathToFileURL(resolve(pkg, "bundler.js")));
    respond(new Response(null, { status: 404 }));
    await assert.rejects(failed.initialized, /HTTP 404/);
    assert.throws(() => failed.renderMermaidClassicTheme(seq), /HTTP 404/);
    assert.equal(requests, 2);
} finally {
    globalThis.fetch = originalFetch;
}
console.log("Wasm loaders, marker references, local styles and complete dates passed");
