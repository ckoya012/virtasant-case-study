import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import "./globals.css";

/** Hanken Grotesk (SIL Open Font License, fonts/OFL.txt), served with the app: no request to a font host. */
const hanken = localFont({
  src: "./fonts/hanken-grotesk.woff2",
  weight: "100 900",
  variable: "--font-hanken",
});

export const metadata: Metadata = {
  title: "Helias · AI spend",
  description: "AI spend and usage across Bedrock, Azure OpenAI, Vertex AI, Anthropic, OpenAI and Gemini",
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={hanken.variable}>
      <body>{children}</body>
    </html>
  );
}
