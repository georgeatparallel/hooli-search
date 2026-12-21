# Optional Custom Fonts

Hooli Search defaults cleanly to your OS sans-serif stack (`-apple-system, BlinkMacSystemFont, sans-serif`) and automatically loads **PP Neue Montreal** if you install it locally.

## Using PP Neue Montreal (Personal Use)

Download **PP Neue Montreal** directly from Pangram Pangram:
https://pangrampangram.com/products/neue-montreal

Then either:
1. Install the `.otf` files into your macOS user fonts folder (`~/Library/Fonts/`), **or**
2. Drop the `.otf` files directly into this `./fonts/` directory (gitignored so licensed font files are never committed):
   - `PPNeueMontreal-Light.otf`
   - `PPNeueMontreal-LightItalic.otf`
   - `PPNeueMontreal-Regular.otf`
   - `PPNeueMontreal-Italic.otf`
   - `PPNeueMontreal-Semibold.otf`
   - `PPNeueMontreal-SemiboldItalic.otf`
   - `PPNeueMontreal-Extrabold.otf`

To use any other font family, edit `--font` in `styles.css`.
