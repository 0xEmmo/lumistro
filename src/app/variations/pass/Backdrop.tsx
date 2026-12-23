"use client";

import { useEffect } from "react";

/** Paints the page behind the variation (overscroll, body margin) and restores it on the way out. */
export default function Backdrop({ color }: { color: string }) {
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const previous = {
      html: html.style.backgroundColor,
      body: body.style.backgroundColor,
      margin: body.style.margin,
    };
    html.style.backgroundColor = color;
    body.style.backgroundColor = color;
    body.style.margin = "0";
    return () => {
      html.style.backgroundColor = previous.html;
      body.style.backgroundColor = previous.body;
      body.style.margin = previous.margin;
    };
  }, [color]);
  return null;
}
