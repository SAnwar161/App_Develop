import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "#090b10",
        panel: "#10141d",
        surface: "#161c28",
        border: "#252f42",
        accent: {
          DEFAULT: "#6366f1",
          hover: "#4f46e5",
          soft: "rgba(99, 102, 241, 0.14)",
        },
      },
    },
  },
  plugins: [],
};

export default config;
