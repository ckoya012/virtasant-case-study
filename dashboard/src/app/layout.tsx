import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Helias · AI spend",
  description: "AI spend and usage across Bedrock, Azure OpenAI, Vertex AI, Anthropic, OpenAI and Gemini",
};
export const viewport: Viewport = { themeColor: "#f5f5f7" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
