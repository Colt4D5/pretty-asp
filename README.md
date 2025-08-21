# ASP Classic Formatter

A lightweight formatter for Classic ASP (.asp, .asa) mixing VBScript and HTML.

Features:
- Format whole document or current selection
- Commands in Command Palette and Editor context menu
- Registers as a formatting provider for the `asp` language
- Basic indentation for HTML and VBScript blocks inside `<% %>`
- Configurable preferences

## Commands
- ASP: Format Document (aspFormatter.formatDocument)
- ASP: Format Selection (aspFormatter.formatSelection)

## Settings
- aspFormatter.indentStyle: "spaces" | "tabs" (default: spaces)
- aspFormatter.indentSize: number (default: 2)
- aspFormatter.endOfLine: "auto" | "lf" | "crlf" (default: auto)
- aspFormatter.trimTrailingWhitespace: boolean (default: true)
- aspFormatter.alignAspDelimiters: boolean (default: true)
- aspFormatter.html.bracketsOnNewLine: boolean (default: false)
- aspFormatter.vb.compactElse: boolean (default: false)

## Development
- npm install
- npm run watch
- Launch the "Run Extension" debug configuration

## Notes
The formatter is intentionally conservative and focuses on indentation and whitespace. Real-world ASP often mixes HTML and VBScript; open issues with edge cases and examples to improve rules.
