# Christmas key faces

From 1 December through 6 January each Kirocan key can show its own Christmas face: one complete
image with the illustration and the label lettering baked in. The plugin shows it as-is, scaled to
the key, and prints no text on it. Every face is optional. A key without an image shows its normal
Logi label, the same as outside the window.

Save each face here as `<file name>` from the table. The name is the action's class name, which
saved key assignments and Logi profiles refer to, so it must match exactly (case included).

| Action in Options+ | Class name | File name | Label on the key today (`⏎` = line break) | README page |
|---|---|---|---|---|
| Screenshot | `ScreenshotToChat` | `ScreenshotToChat.png` | `Screen⏎Capture` | 1 (tile 0) |
| Be Honest | `BeHonestSnippet` | `BeHonestSnippet.png` | `Be⏎Honest` | 1 (tile 1) |
| Don't Code Yet | `DontCodeYetSnippet` | `DontCodeYetSnippet.png` | `Don't⏎Code Yet` | 1 (tile 2) |
| Show Options | `ShowOptionsSnippet` | `ShowOptionsSnippet.png` | `Show⏎Options` | 1 (tile 3) |
| Explain Why | `ExplainWhySnippet` | `ExplainWhySnippet.png` | `Explain⏎Why` | 1 (tile 4) |
| Stop Kiro | `KiroStopCommand` | `KiroStopCommand.png` | `Stop` | 1 (tile 5) |
| Keep Short | `KeepShortSnippet` | `KeepShortSnippet.png` | `Keep⏎Short` | 1 (tile 6) |
| No Tests | `NoTestsSnippet` | `NoTestsSnippet.png` | `No⏎Tests` | 1 (tile 7) |
| Go! | `YesCommand` | `YesCommand.png` | `Go!` | 1 (tile 8) |
| New Session | `NewSessionCommand` | `NewSessionCommand.png` | `New⏎Session` | 2 |
| Struct Prompt | `StructPromptCommand` | `StructPromptCommand.png` | `Struct` | 2 |
| Inline Chat | `InlineChatCommand` | `InlineChatCommand.png` | `Inline⏎Chat` | 2 |
| Terminal to Chat | `TerminalToChatCommand` | `TerminalToChatCommand.png` | `Terminal⏎→ Chat` | 2 |
| Screen Record | `ScreenRecordCommand` | `ScreenRecordCommand.png` | `Screen⏎Record` | 2 |
| Understand Workspace | `UnderstandWorkspaceCommand` | `UnderstandWorkspaceCommand.png` | `Understand⏎Workspace` | 2 |
| iPhone Camera | `IPhoneCameraCommand` | `IPhoneCameraCommand.png` | `iPhone⏎Record` | 2 |
| Start Spec | `StartSpecCommand` | `StartSpecCommand.png` | `Start⏎Spec` | 2 |
| Git Commit | `GitCommitCommand` | `GitCommitCommand.png` | `Git⏎Commit` | 2 |
| Ask Kiro | `AskKiroCommand` | `AskKiroCommand.png` | `Ask⏎Kiro` | default profile |
| Criticize | `CriticizeCommand` | `CriticizeCommand.png` | `Criticize` | 3 (tile 0) |
| Refactor | `RefactorCommand` | `RefactorCommand.png` | `Refactor` | 3 (tile 1) |
| Write Tests | `TestWriteCommand` | `TestWriteCommand.png` | `Write Tests` | 3 (tile 2) |
| Explain | `ExplainCommand` | `ExplainCommand.png` | `Explain` | 3 (tile 3) |
| Fix Bug | `FixBugCommand` | `FixBugCommand.png` | `Fix Bug` | 3 (tile 4) |
| Optimize | `OptimizeCommand` | `OptimizeCommand.png` | `Optimize` | 3 (tile 5) |
| Review | `ReviewCommand` | `ReviewCommand.png` | `Review` | 3 (tile 6) |
| Document | `DocumentCommand` | `DocumentCommand.png` | `Document` | 3 (tile 7) |
| Simplify | `SimplifyCommand` | `SimplifyCommand.png` | `Simplify` | 3 (tile 8) |

The plugin also registers **Session Navigate** (`KiroSessionDial`), a dial. It has no key face, so it
needs no image.

## Rules

`npm run generate:sprites -- --christmas-only` checks every image here and names the file and the rule
when one fails. `scripts/build-release.sh` refuses to package a face that failed or is out of date.

1. K1: PNG, square, at least 256×256, fully opaque. 2048×2048 from Gemini is fine.
2. K2: The file name is one of the class names above.
3. Warning only: the corners. The key is square. Art with rounded corners on a white or light
   background shows light corners on the LCD, so fill the image to its edges.
4. Checked by eye in `key-faces-proof.png` (made by `npm run preview:sprites`): the lettering reads at key
   size. The key is drawn at 116×116 px, so keep the label large and short.

Pages 1 and 3 still show the walking ghost while Kiro works, and the "Old bridge / Press to fix" face
always takes priority.

## Size

The images here are only the source. The generator writes the packaged copy at the key size,
116×116 (`PluginImageSize.Width116`, what Logi requests for the MX Creative Console), to
`assets/sprites/keys/christmas/<ClassName>.png`. Logi's renderer shows that copy pixel for pixel. A
2048 px face becomes about 26 KB in the package.
