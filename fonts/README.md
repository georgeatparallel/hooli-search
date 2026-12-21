# Optional Custom Fonts

Hooli serves Google Sans and Roboto locally. The Latin variable fonts come from [Google Fonts](https://fonts.google.com/) under the SIL Open Font License. The license files are included alongside the fonts.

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

To activate your custom font, edit `--font` in `styles.css`.
