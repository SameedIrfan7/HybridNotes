export function reviewCloudRequest(contents, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => finish(false);
    const dialog = document.createElement("dialog");
    dialog.className = "learning-hub";
    dialog.setAttribute("aria-label", "Review cloud request");
    function finish(approved) {
      signal?.removeEventListener("abort", cancel);
      dialog.remove();
      if (approved) resolve();
      else reject(new DOMException("Cloud request cancelled", "AbortError"));
    }
    if (signal?.aborted) return cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    dialog.addEventListener("cancel", cancel);
    const heading = document.createElement("h2");
    heading.textContent = "Review before sending to Gemini";
    dialog.append(heading);
    for (const [index, message] of contents.entries()) {
      const label = document.createElement("h3");
      label.textContent = index === contents.length - 1 ? "Current request" : "History · " + message.role;
      dialog.append(label);
      for (const part of message.parts) {
        if (typeof part.text === "string") {
          const text = document.createElement("p");
          text.style.whiteSpace = "pre-wrap";
          text.textContent = part.text;
          dialog.append(text);
        } else if (part.inlineData) {
          const image = document.createElement("img");
          image.alt = "Attached photo";
          image.style.maxWidth = "100%";
          image.src = "data:" + part.inlineData.mimeType + ";base64," + part.inlineData.data;
          const caption = document.createElement("p");
          caption.textContent = "This photo is sent as-is. Personal details inside it are not masked.";
          dialog.append(caption, image);
        }
      }
    }
    for (const approved of [false, true]) {
      const button = document.createElement("button");
      button.className = approved ? "pill-btn btn-primary" : "pill-btn btn-ghost";
      button.textContent = approved ? "Send to cloud" : "Cancel";
      button.onclick = () => finish(approved);
      dialog.append(button);
    }
    document.body.append(dialog);
    dialog.showModal();
    dialog.scrollTop = 0;
  });
}
