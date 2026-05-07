# deepseek-tui

Terminal User Interface for DeepSeek V4 models — chat interface with model switching and streaming responses.

## Features

- **Chat with DeepSeek models** in your terminal
- **Model switching** — toggle between `deepseek-chat` (V3) and `deepseek-reasoner` (R1) with `Ctrl+M`
- **Streaming responses** — see tokens as they arrive
- **Conversation history** — scroll back with PageUp/PageDown
- **Lightweight** — no heavy dependencies, uses Node.js built-in `fetch`
- **Linux-ready** — built for cloud server deployment

## Quick Start

```bash
# Install globally
npm install -g deepseek-tui

# Run with API key
deepseek-tui --api-key sk-your-key-here

# Or set environment variable
export DEEPSEEK_API_KEY=sk-your-key-here
deepseek-tui
```

## Usage

```
deepseek-tui [options]

Options:
  --api-key <key>   DeepSeek API key
  --model <model>   Model to use (default: deepseek-chat)
  --base-url <url>  API base URL (default: https://api.deepseek.com)
  -h, --help        Show help

Available models:
  deepseek-chat      通用对话模型，速度快，性价比高
  deepseek-reasoner  推理增强模型，擅长复杂逻辑与数学
```

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Enter` | Send message |
| `Shift+Enter` | New line in input |
| `Ctrl+M` | Switch model |
| `Ctrl+L` | Clear display |
| `PageUp/Down` | Scroll chat history |
| `Home/End` | Jump to top/bottom |
| `F1` / `?` | Help |
| `Esc` / `Ctrl+C` | Quit |

## Configuration

Config file location:
- Linux/macOS: `~/.config/deepseek-tui/config.json`
- Windows: `%APPDATA%\deepseek-tui\config.json`

```json
{
  "apiKey": "sk-...",
  "baseUrl": "https://api.deepseek.com",
  "model": "deepseek-chat",
  "systemPrompt": "You are a helpful assistant."
}
```

Environment variables override config file:
- `DEEPSEEK_API_KEY`
- `DEEPSEEK_BASE_URL`
- `DEEPSEEK_MODEL`

## Development

```bash
git clone https://github.com/your-username/deepseek-tui.git
cd deepseek-tui
npm install
npm run dev        # Run with tsx (development)
npm run build      # Build TypeScript
npm start          # Run compiled JS
```

## Deployment (Linux Server)

```bash
# Install Node.js 18+
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# Install deepseek-tui
npm install -g deepseek-tui

# Set API key
echo 'export DEEPSEEK_API_KEY=sk-your-key' >> ~/.bashrc
source ~/.bashrc

# Run
deepseek-tui
```

## License

MIT
