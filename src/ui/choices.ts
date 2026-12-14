/** 单选组仅保留一个 Tab 停靠点，方向键循环，跳过不可用项。 */
export function bindChoices(group: HTMLElement): void {
  group.addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const choices = Array.from(group.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const index = choices.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const next = choiceIndex(index, choices.length, event.key);
    if (next === null) return;
    event.preventDefault();
    const button = choices[next]!;
    button.focus();
    button.click();
  });
}

export function choiceIndex(index: number, count: number, key: string): number | null {
  if (!count) return null;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (index + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return (index + count - 1) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
