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

/**
 * Archivo (SIL Open Font License, fonts/OFL-Archivo.txt) for titles and figures, as on the design page.
 * One cut of the variable font, 76% wide and bold, so the file is small:
 * fonttools varLib.instancer archivo-latin-wdth-normal.woff2 wdth=76 wght=700
 */
const archivo = localFont({
  src: "./fonts/archivo-condensed-bold.woff2",
  weight: "700",
  variable: "--font-archivo",
});

export const metadata: Metadata = {
  title: "Helias · AI spend",
  description:
    "AI spend and usage across Bedrock, Azure OpenAI, Vertex AI, Anthropic, OpenAI and Google AI Studio",
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${hanken.variable} ${archivo.variable}`}>
      <body>{children}</body>
    </html>
  );
}
