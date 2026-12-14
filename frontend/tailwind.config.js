/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        noc: {
          bg: "#09090b",
          surface: "#0b1120",
          card: "#0f172a",
          border: "#1e293b",
        },
      },
    },
  },
  plugins: [],
};
