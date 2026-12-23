import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.tsx", "./components/**/*.tsx"],
  theme: {
    extend: {
      colors: {
        canvas: "#FAFAF7",
        paper: "#FFFFFF",
        ink: "#1C1C1C",
        muted: "#6B6B6B",
        line: "#E7E5E0",
        accent: "#2F5BEA",
        origin: "#8A8A8A",
        turn: "#2F5BEA",
        standard: "#1F9D6B",
        frontier: "#E0782A",
      },
      fontFamily: { sans: ["Pretendard Variable", "sans-serif"] },
      borderRadius: { panel: "12px" },
      boxShadow: { panel: "0 3px 12px #1c1c1c06" },
    },
  },
} satisfies Config;
