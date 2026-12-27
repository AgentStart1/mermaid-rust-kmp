# mermaid-rust-kmp

`mermaid-rust-kmp` 为 [Merman](https://crates.io/crates/merman) 提供 Kotlin Multiplatform 绑定。在 Android 和 JVM 上通过 Rust 原生库，在 Kotlin/Wasm 上通过 WebAssembly，将 Mermaid 文本渲染为 SVG 字符串。

## 支持的平台

| 平台 | 状态 |
| --- | --- |
| Android | API 26+ |
| JVM / Desktop | Linux x86_64、Windows x86_64、macOS 15+（Intel 和 Apple Silicon） |
| Kotlin/Wasm 浏览器 | 已支持 |
| Kotlin/JS | 尚不支持原生渲染 |
| iOS | 尚不支持原生渲染 |

[0.0.1-alpha6](https://github.com/storytellerF/mermaid-rust-kmp/releases/tag/v0.0.1-alpha6) 包含表中列出的四种桌面原生库。早期版本 `0.0.1-alpha2` 的桌面支持仅限 Linux x86_64。

## 添加依赖

从 Maven Central 添加 Kotlin Multiplatform 依赖。可用版本见 [Maven Central](https://central.sonatype.com/artifact/io.github.storytellerf/mermaidffi-kmp)。

```kotlin
implementation("io.github.storytellerf:mermaidffi-kmp:<version>")
```

将依赖添加到每个需要渲染图表的 source set。例如，Android 和 JVM 可以共用一个 source set：

```kotlin
kotlin {
    sourceSets {
        val jvmAndAndroidMain by creating {
            dependsOn(commonMain.get())
            dependencies {
                implementation("io.github.storytellerf:mermaidffi-kmp:<version>")
            }
        }
        androidMain { dependsOn(jvmAndAndroidMain) }
        jvmMain { dependsOn(jvmAndAndroidMain) }
    }
}
```

Kotlin/Wasm 目标使用与 Maven 依赖同版本的 npm 包。预发布版本可在 [npm 的版本列表](https://www.npmjs.com/package/mermaid-ffi-wasm?activeTab=versions) 中查看。

```kotlin
wasmJsMain.dependencies {
    implementation("io.github.storytellerf:mermaidffi-kmp:<version>")
    implementation(npm("mermaid-ffi-wasm", "<version>"))
}
```

## 使用

从 `com.storyteller_f.mermaid_kmp` 导入函数，传入 Mermaid 语法，即可获得 SVG 文本。

```kotlin
import com.storyteller_f.mermaid_kmp.renderMermaid

val svg = renderMermaid(
    """flowchart LR
        A[Start] --> B{Decision}
        B -->|Yes| C[OK]
        B -->|No| D[Cancel]
    """.trimIndent(),
)
```

### 主题与间距

以下接口对应本分支源码，使用已发布依赖时请核对版本。旧入口 `renderMermaid(input)`、`renderMermaidClassicTheme(input)` 和 `renderMermaidWithSpacing(input, nodeSpacing, rankSpacing)` 固定使用 Light。需要跟随宿主界面时，每次配色变化后重新渲染。

```kotlin
import com.storyteller_f.mermaid_kmp.*

fun renderForHost(source: String, dark: Boolean): String {
    val preset = if (dark) MermaidTheme.Dark else MermaidTheme.Light
    val theme = preset.copy(background = "transparent", line = if (dark) "#93C5FD" else "#1D4ED8")
    return renderMermaidWithSpacingAndTheme(source, 80f, 130f, theme)
}

fun renderDark(source: String) = renderMermaidWithTheme(source, MermaidTheme.Dark)
```

`MermaidTheme()` 与 `MermaidTheme.Light` 等价。五个颜色字段均可单独设置为 `#RRGGBB`，传 `null` 恢复所选预设。以下范围适用于标准流程图和时序图。

| 字段 | 作用 |
| --- | --- |
| `background` | 根画布，Light 默认白色，Dark 默认 `#111827`。也接受 `"transparent"` |
| `text` | 节点、边标签、参与者和消息文字 |
| `fill` | 节点和参与者填充 |
| `border` | 节点和参与者边框 |
| `line` | 连线、生命线、消息线及标准箭头 |

主题及显式传入的流程图同层节点间距、层级间距优先于图内配置，支持零间距。局部 `style`、`linkStyle` 仍可强调节点或连线。流程图边标签用实色画布局部遮线，透明时用节点填充或预设填充。请按实际宿主底色选择可读的文字和线色。

### Wasm 首次加载与显示

在 `wasmJsMain` 的挂起函数中等待一次，再使用任一同步入口。并发等待共享同一 npm 模块。提前调用会报告未就绪，下载或编译失败会传递原始错误。

```kotlin
import com.storyteller_f.mermaid_kmp.*

suspend fun firstSvg(source: String): String {
    awaitMermaidReady()
    return renderMermaidWithTheme(source, MermaidTheme.Light)
}
```

同一 DOM 直接内联多张 SVG 会因样式和内部 ID 重复而串色或误引箭头。可信 SVG 请每图使用独立 ShadowRoot 或独立文档。显示外部输入前请按宿主安全要求处理 SVG。Android 和 JVM 返回 SVG 字符串，显示效果取决于解码器对 CSS、`foreignObject` 和透明背景的支持。

所有入口都会抛出渲染错误。Android/JVM 使用 `FfiException`，Wasm 保留 JavaScript 异常。请在 UI 或服务边界捕获并显示错误。

### 从旧版时序图迁移

按 [Mermaid 时序图文档](https://mermaid.js.org/syntax/sequenceDiagram.html#activations) 和 [Mermaid 11.12.2](https://www.npmjs.com/package/mermaid/v/11.12.2) 的行为，`+` 激活接收方，`-` 停用发送方。以下两条消息已经配对，末尾再写 `deactivate B` 会报 B 未激活。

```mermaid
sequenceDiagram
    participant A
    participant B
    A->>+B: request
    B-->>-A: reply
```

- 旧图用 `A-->>-B: done` 停用 B 时，请改为 `A-->>B: done` 后另起一行写 `deactivate B`，并确保 B 已激活。嵌套激活每次只停一层。创建参与者不会自动激活它。
- 参与者可[隐式声明](https://mermaid.js.org/syntax/sequenceDiagram.html#participants)。即使已声明 Alice 和 Bob，`Alice->>John: Hello` 也会引入 John。旧版依赖未知角色异常发现拼写错误的调用方需自行核对名称。需要固定顺序时请先显式声明发送方，再创建接收方。
- `activate` 和 `deactivate` 本身不声明参与者。激活目标按整张图的角色 ID 检查。仅声明 A 却激活 B 时，即使随后停用 B，也会报 `Unknown activation target 'B'`。可添加 `participant B`，也可以在激活后通过消息、声明或创建语句引入 B。显示别名不能替代激活目标的 ID。旧版忽略的非法尾句、重复停用会触发严格解析错误。

## 示例应用

[`sample/`](./sample) 是 Compose Multiplatform 应用，包含 Android、Desktop、Web（JS/Wasm）和 iOS 入口，提供 Mermaid 编辑器并显示生成的 SVG 文本。

运行和测试命令见 [示例应用指南](./sample/README.md#运行应用)。

示例的 iOS 和 Kotlin/JS 目标显示“Native rendering not yet supported”提示。Wasm、Android 和 JVM 目标会调用本库。

示例界面默认跟随系统或宿主的浅色、深色主题，切换时保留编辑内容和渲染结果。主题仅影响控件、页面背景与 SVG 源码文字，不修改生成的 SVG 或 Mermaid 图形主题。

源码构建、验证和发布说明见 [DEVELOPMENT.md](./DEVELOPMENT.md)。
