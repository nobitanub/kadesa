import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

/**
 * Token visual — UX_SPEC §1 (produksi).
 * Navy produksi TETAP #14213D (G1-R16 / ADR 0009 draft).
 * Navy Space #0B1E3D HANYA kulit prototipe, dilarang di sini.
 */
const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./modules/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "1rem",
      screens: { "2xl": "1280px" },
    },
    extend: {
      colors: {
        navy: {
          DEFAULT: "#14213D",
          50: "#EEF2F7",
          100: "#D9E1EC",
          600: "#1D3257",
          700: "#182A49",
          800: "#14213D",
          900: "#0F1930",
        },
        action: { DEFAULT: "#2563EB", dark: "#1D4ED8" },
        teal: { DEFAULT: "#0F766E", dark: "#0B5E57" },
        ink: { DEFAULT: "#172033", muted: "#667085" },
        surface: "#FFFFFF",
        page: "#F5F7FB",
        line: "#E5EAF2",
        success: "#15803D",
        warning: "#D97706",
        danger: "#DC2626",
        border: "#E5EAF2",
        input: "#E5EAF2",
        ring: "#2563EB",
        background: "#F5F7FB",
        foreground: "#172033",
        primary: {
          DEFAULT: "#14213D",
          foreground: "#FFFFFF",
        },
        secondary: {
          DEFAULT: "#EEF2F7",
          foreground: "#14213D",
        },
        muted: {
          DEFAULT: "#EEF2F7",
          foreground: "#667085",
        },
        accent: {
          DEFAULT: "#0F766E",
          foreground: "#FFFFFF",
        },
        destructive: {
          DEFAULT: "#DC2626",
          foreground: "#FFFFFF",
        },
        card: {
          DEFAULT: "#FFFFFF",
          foreground: "#172033",
        },
        popover: {
          DEFAULT: "#FFFFFF",
          foreground: "#172033",
        },
      },
      borderRadius: {
        lg: "1rem",
        md: "0.75rem",
        sm: "0.5rem",
        xl: "1rem",
      },
      // KPI dikunci tingginya (Gate 1 §2.3): 84px desktop / 104px mobile.
      height: {
        "kpi-desktop": "84px",
        "kpi-mobile": "104px",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [animate],
};

export default config;
