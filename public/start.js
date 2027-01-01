// Keep a recovery path even when a static dependency of app.js is unavailable.
import("./app.js").catch(() => {
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = "HissaNest couldn’t load. Check your connection and reload.";
  const reload = document.createElement("button");
  reload.type = "button";
  reload.textContent = "Reload HissaNest";
  reload.onclick = () => location.reload();
  document.getElementById("root").replaceChildren(message, reload);
});
