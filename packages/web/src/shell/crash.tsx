import { Component, type ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { WindowStrip } from "./window-buttons.tsx";

/** Without this, one mistake while drawing leaves an empty window. */
export class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="grid h-full place-items-center p-6 text-center">
        <WindowStrip />
        <div>
          <h1 className="text-heading2 font-medium">This window stopped working</h1>
          <p className="mt-2 text-body text-muted-foreground">
            Your chats are safe, and your bots keep going.
          </p>
          <Button className="mt-5" onClick={() => location.reload()}>
            Open it again
          </Button>
        </div>
      </main>
    );
  }
}
