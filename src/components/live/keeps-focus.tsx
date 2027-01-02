"use client";

import { Component, type ReactNode } from "react";
import { land, sectionsOf } from "@/lib/return-focus";

type Held = { at: Element; around: Element[] };

/** A page drawn again under someone, its focused button or link gone with another person's change: the focus goes to its section's heading, in place, never the page's start. */
export class KeepsFocus extends Component<{ children: ReactNode }> {
  root: HTMLDivElement | null = null;
  getSnapshotBeforeUpdate(): Held | null {
    const at = document.activeElement;
    return at && this.root?.contains(at)
      ? { at, around: sectionsOf(at) }
      : null;
  }
  componentDidUpdate(_: unknown, __: unknown, held: Held | null) {
    if (!held || held.at.isConnected) return;
    if (document.activeElement !== document.body) return;
    land(held.around, { preventScroll: true });
  }
  render() {
    return (
      <div ref={(el) => void (this.root = el)} className="contents">
        {this.props.children}
      </div>
    );
  }
}
