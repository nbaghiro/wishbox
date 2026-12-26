// Interactive in-game widgets over the stage: the one map from keys to navigation actions.

export type NavigationAction =
    "move-up" | "move-down" | "move-left" | "move-right" | "confirm" | "back";

const keys: Readonly<Record<string, NavigationAction>> = {
    ArrowUp: "move-up",
    ArrowDown: "move-down",
    ArrowLeft: "move-left",
    ArrowRight: "move-right",
    Enter: "confirm",
    " ": "confirm",
    Escape: "back",
};

export function navigationAction(key: string): NavigationAction | undefined {
    return keys[key];
}
