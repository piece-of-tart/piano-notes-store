const list = document.querySelector("ol");

async function render() {
  const response = await fetch("/api/editions" + location.search);
  if (!response.ok) throw new Error(response.statusText);
  for (const { title, seconds } of await response.json()) {
    const item = document.createElement("li");
    item.textContent = title;
    const time = document.createElement("time");
    time.dateTime = `PT${seconds}S`;
    time.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    item.append(time);
    list.append(item);
  }
}

render().catch(() => { list.textContent = "Не удалось получить каталог"; });
