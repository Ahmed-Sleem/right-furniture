/** One application of the existing public checkout button theme; no literal design values or business state. */
export function styleCheckoutButtons(container: HTMLElement): void {
  for (const button of container.querySelectorAll("button")) button.classList.add("btn", button.type === "submit" ? "acc" : "o");
}
