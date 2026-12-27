use boltffi::*;
use merman::render::{
    HeadlessRenderer, RootBackgroundPostprocessor, ScopedCssPostprocessor, SvgPipeline,
    SvgRenderOptions,
};
use serde_json::json;

boltffi::scaffolding!();

#[export]
pub fn render_mermaid(input: String) -> Result<String, String> {
    render(&input, None, Palette::default(), None)
}

#[export]
pub fn render_mermaid_with_spacing(
    input: String,
    node_spacing: f32,
    rank_spacing: f32,
) -> Result<String, String> {
    render(
        &input,
        Some((node_spacing, rank_spacing)),
        Palette::default(),
        None,
    )
}

#[export]
pub fn render_mermaid_classic_theme(input: String) -> Result<String, String> {
    render_mermaid(input)
}

// Flat wire types keep JNI and Wasm bindings identical. Empty colors inherit the preset.
#[export]
#[allow(clippy::too_many_arguments)]
pub fn render_mermaid_configured(
    input: String,
    spaced: bool,
    node_spacing: f32,
    rank_spacing: f32,
    dark: bool,
    background: String,
    text: String,
    fill: String,
    border: String,
    line: String,
    now_ms: f64,
    offset_minutes: i32,
) -> Result<String, String> {
    let palette = Palette {
        dark,
        background,
        text,
        fill,
        border,
        line,
    };
    let clock = cfg!(target_arch = "wasm32").then_some((now_ms as i64, offset_minutes));
    render(
        &input,
        spaced.then_some((node_spacing, rank_spacing)),
        palette,
        clock,
    )
}

#[derive(Default)]
struct Palette {
    dark: bool,
    background: String,
    text: String,
    fill: String,
    border: String,
    line: String,
}

impl Palette {
    fn variables(&self) -> Result<serde_json::Value, String> {
        let mut vars = json!({});
        for (color, keys) in [
            (&self.background, &["background"][..]),
            (
                &self.text,
                &["nodeTextColor", "actorTextColor", "signalTextColor"],
            ),
            (&self.fill, &["mainBkg", "actorBkg"]),
            (&self.border, &["nodeBorder", "actorBorder"]),
            (&self.line, &["lineColor", "signalColor", "actorLineColor"]),
        ] {
            if color.is_empty() || (keys[0] == "background" && color == "transparent") {
                continue;
            }
            if color.len() != 7
                || !color.starts_with('#')
                || !color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
            {
                return Err("Expected #RRGGBB color".into());
            }
            for key in keys {
                vars[*key] = json!(color);
            }
        }
        Ok(vars)
    }

    fn pipeline(&self) -> SvgPipeline {
        let canvas = match self.background.as_str() {
            "" if self.dark => "#111827",
            "" => "#ffffff",
            value => value,
        };
        let mut pipeline = SvgPipeline::parity();
        if self.dark || !self.background.is_empty() {
            pipeline = pipeline.with_postprocessor(RootBackgroundPostprocessor::new(canvas));
        }
        let label = if canvas != "transparent" {
            canvas
        } else if !self.fill.is_empty() {
            &self.fill
        } else if self.dark {
            "#1f2020"
        } else {
            "#ECECFF"
        };
        // Only mask the line immediately behind the text, in both HTML and SVG label modes.
        pipeline.with_postprocessor(ScopedCssPostprocessor::new(format!(
            ".edgeLabel p,.edgeLabel .labelBkg,.edgeLabel span.edgeLabel{{background-color:{label}!important}}\
             .edgeLabel rect.background{{fill:{label}!important;opacity:1!important;fill-opacity:1!important}}"
        )))
    }
}

// Use Merman's standard typed sequence parser. Check the completed model so an
// actor introduced by a later message, declaration or creation is already known.
fn parse_sequence(
    code: &str,
    meta: &merman::ParseMetadata,
) -> merman::Result<merman::RenderSemanticModel> {
    // Merman's sequence LINETYPE_ACTIVE_START is private.
    const ACTIVE_START: i32 = 17;
    let model = merman::diagrams::sequence::parse_sequence_model_for_render(code, meta)?;
    for message in &model.messages {
        if message.message_type == ACTIVE_START
            && let Some(id) = message.from.as_deref()
            && !model.actors.contains_key(id)
        {
            return Err(merman::Error::diagram_parse_fallback(
                &meta.diagram_type,
                format!("Unknown activation target '{id}'"),
            ));
        }
    }
    Ok(merman::RenderSemanticModel::Sequence(model))
}

fn render(
    input: &str,
    spacing: Option<(f32, f32)>,
    palette: Palette,
    clock: Option<(i64, i32)>,
) -> Result<String, String> {
    let mut config = merman::generated::default_site_config();
    config.set_value(
        "theme",
        json!(if palette.dark { "dark" } else { "default" }),
    );
    config.set_value("themeVariables", palette.variables()?);
    let secure = config.as_value_mut()["secure"]
        .as_array_mut()
        .ok_or("Missing secure defaults")?;
    secure.push(json!("theme"));
    if let Some((node, rank)) = spacing {
        secure.extend([json!("nodeSpacing"), json!("rankSpacing")]);
        // A scalar flowchart directive would replace the whole section before key filtering.
        let pre = merman::preprocess::preprocess_diagram(input, merman::Engine::new().registry())
            .map_err(|err| err.to_string())?;
        if pre
            .config
            .as_value()
            .get("flowchart")
            .is_some_and(|v| !v.is_object())
        {
            secure.push(json!("flowchart"));
        }
        // Numeric 0 falls through to Merman's default spacing.
        let distance = |v: f32| if v == 0.0 { json!("0") } else { json!(v) };
        config.set_value("flowchart.nodeSpacing", distance(node));
        config.set_value("flowchart.rankSpacing", distance(rank));
    }
    let mut renderer = HeadlessRenderer::new()
        .with_site_config(config)
        .with_strict_parsing();
    renderer
        .engine
        .render_diagram_registry_mut()
        .insert("sequence", parse_sequence);
    if let Some((ms, offset)) = clock {
        let local = ms
            .checked_add(i64::from(offset) * 60_000)
            .and_then(chrono::DateTime::from_timestamp_millis)
            .ok_or("Invalid local date")?;
        renderer = renderer
            .with_fixed_today(Some(local.date_naive()))
            .with_fixed_local_offset_minutes(Some(offset))
            .with_svg_options(SvgRenderOptions {
                now_ms_override: Some(ms),
                ..Default::default()
            });
    }
    require_svg(
        renderer
            .render_svg_with_pipeline_sync(input, &palette.pipeline())
            .map_err(|err| err.to_string()),
    )
}

fn require_svg(result: Result<Option<String>, String>) -> Result<String, String> {
    result?.ok_or_else(|| "No diagram to render".into())
}

#[test]
fn missing_svg_is_an_error() {
    assert_eq!(require_svg(Ok(None)), Err("No diagram to render".into()));
    assert_eq!(require_svg(Err("syntax".into())), Err("syntax".into()));
    assert_eq!(require_svg(Ok(Some("svg".into()))), Ok("svg".into()));
}
