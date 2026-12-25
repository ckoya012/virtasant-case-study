import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Helias · AI spend",
  description: "AI spend and usage across Bedrock, Azure OpenAI, Vertex AI, Anthropic, OpenAI and Gemini",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body className="font-sans text-slate-700">{children}</body>
    </html>
  );
}
