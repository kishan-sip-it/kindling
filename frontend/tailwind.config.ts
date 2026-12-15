import type { Config } from "tailwindcss";

// Colours are CSS variables from src/styles/tokens.css (spec §9), so the
// dark theme only swaps variables. Stage colours: stage-<key>-{dot,bg,fg}.
const v = (name: string) => `var(--${name})`;
const stage = (key: string) => ({ dot: v(`stage-${key}-dot`), bg: v(`stage-${key}-bg`), fg: v(`stage-${key}-fg`) });

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["selector", '[data-theme="dark"]'],
  theme: {
    // Spec §7.0 breakpoints: <768 mobile, 768 icon rail, 1280 full rail, 1600 third column.
    screens: { sm: "640px", md: "768px", lg: "1024px", xl: "1280px", "2xl": "1600px" },
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        sunken: v("sunken"),
        line: v("line"),
        ink: { DEFAULT: v("ink"), 2: v("ink-2"), 3: v("ink-3") },
        ember: { DEFAULT: v("ember"), ink: v("ember-ink"), soft: v("ember-soft") },
        danger: v("danger"),
        focus: v("focus"),
        scrim: v("scrim"),
        stage: {
          new: stage("new"),
          contacted: stage("contacted"),
          qualified: stage("qualified"),
          won: stage("won"),
          lost: stage("lost"),
        },
      },
      borderRadius: { ctl: "6px", card: "10px" },
      fontFamily: {
        sans: ['"Inter Variable"', "system-ui", "sans-serif"],
        display: ['"Fraunces Variable"', "Georgia", "serif"],
      },
      fontSize: {
        xs: ["12px", "1.5"],
        sm: ["13px", "1.5"],
        base: ["14px", "1.5"],
        md: ["16px", "1.5"],
        lg: ["20px", "1.2"],
        xl: ["28px", "1.2"],
        "2xl": ["40px", "1.2"],
      },
      width: { rail: "232px", "rail-wide": "248px", "rail-icon": "64px" },
      transitionDuration: { DEFAULT: "150ms" },
      transitionTimingFunction: { DEFAULT: "cubic-bezier(0, 0, 0.2, 1)" },
    },
  },
  plugins: [],
} satisfies Config;
