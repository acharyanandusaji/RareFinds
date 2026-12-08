(() => {
  const body = document.body;
  const button = document.querySelector(".menu-button");
  const backdrop = document.querySelector(".backdrop");
  const sidebar = document.getElementById("sidebar");

  if (!button || !sidebar) return;

  const setOpen = (open) => {
    body.classList.toggle("nav-open", open);
    button.setAttribute("aria-expanded", String(open));
    if (backdrop) backdrop.hidden = !open;
    if (open) {
      sidebar.querySelector("a")?.focus();
    } else {
      button.focus();
    }
  };

  button.addEventListener("click", () => {
    setOpen(!body.classList.contains("nav-open"));
  });

  backdrop?.addEventListener("click", () => setOpen(false));

  sidebar.addEventListener("click", (event) => {
    if (event.target.closest("a")) setOpen(false);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && body.classList.contains("nav-open")) {
      setOpen(false);
    }
  });

  const desktop = window.matchMedia("(min-width: 861px)");
  desktop.addEventListener("change", (event) => {
    if (event.matches && body.classList.contains("nav-open")) {
      body.classList.remove("nav-open");
      button.setAttribute("aria-expanded", "false");
      if (backdrop) backdrop.hidden = true;
    }
  });
})();
