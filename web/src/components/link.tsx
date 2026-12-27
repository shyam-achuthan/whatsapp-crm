"use client";
import NextLink from "next/link";
import { useState, type ComponentProps } from "react";
/** Loads a page ahead only when someone reaches for the link. By default every link on screen would be loaded again after each live update. */
export default function Link(p: ComponentProps<typeof NextLink>) {
  const [near, set] = useState(false), on = () => set(true);
  return <NextLink {...p} prefetch={near ? null : false} onMouseEnter={on} onFocus={on} onTouchStart={on} />;
}
