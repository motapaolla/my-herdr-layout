// To-do: a checklist per space, in a floating window opened from the palette.
// Done tasks sink below the open ones; unchecking one puts it back at the end of the open ones.
// Double-click a task to edit it: Enter or clicking away saves, Escape cancels,
// an empty text removes the task.
// Each space's list is a markdown file, ~/.config/herdr-todo/<space id>.md
// (the folder is created by `make mods`):
//   # <space name>
//   - [ ] open item
//   - [x] done item
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, theme, home, props, closeOverlay, readTextFile, writeTextFile, checking } from "herdr";

const dir = () => `${home()}/.config/herdr-todo`;

const parse = (text) => (text ?? "").split("\n")
  .map((line) => line.match(/^- \[([ xX])\] (.*)$/))
  .filter(Boolean)
  .map((m) => ({ done: m[1] !== " ", text: m[2] }));

// Open tasks first, done tasks after, each group keeping its order.
const sortDone = (items) => [...items.filter((i) => !i.done), ...items.filter((i) => i.done)];

const format = (name, items) =>
  `# ${name}\n\n${items.map((i) => `- [${i.done ? "x" : " "}] ${i.text}`).join("\n")}\n`;

export default class Todo extends View {
  init(_props, cx) {
    this.space = null;   // id of the space whose list is loaded
    this.items = [];
    this.raw = null;     // file text as last read or written (null: no file yet)
    this.error = null;
    this.input = InputState.new({ placeholder: "Add a task, Enter to save" });
    this.input.on("submit", (_e, cx) => this.add(cx));
    this.editing = null; // { index, text } of the task being edited
    this.edit = InputState.new({});
    this.edit.on("submit", (_e, cx) => this.commit(cx));
    this.edit.on("blur", (_e, cx) => this.commit(cx));
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.input.focus();
  }

  path(id) { return `${dir()}/${id}.md`; }

  load(space, cx) {
    this.space = space.id; this.items = []; this.raw = null; this.error = null;
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const text = await readTextFile(this.path(space.id));
        if (this.space !== space.id) return;
        this.raw = text; this.items = sortDone(parse(text));
      } catch (e) { this.error = String(e); }
      cx.notify();
    });
  }

  save(space, cx) {
    const text = format(space.name, this.items);
    const expected = this.raw;
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(this.path(space.id), text, expected);
        this.raw = text; this.error = null;
      } catch (e) {
        // Changed elsewhere: reload rather than overwrite.
        this.error = "List changed on disk, reloaded."; this.load(space, cx);
      }
      cx.notify();
    });
  }

  add(cx) {
    const text = this.input.value().trim(), space = this.current();
    if (!text || !space) return;
    this.items = [...this.items, { done: false, text }];
    this.input.set_value("");
    this.save(space, cx); cx.notify();
  }

  update(change, cx) {
    const space = this.current();
    if (!space) return;
    this.items = sortDone(change(this.items));
    this.save(space, cx); cx.notify();
  }

  startEdit(i, cx) {
    this.editing = { index: i, text: this.items[i].text };
    this.edit.set_value(this.items[i].text);
    this.edit.focus(); cx.notify();
  }

  // Ends the edit first, so the blur that follows submit or cancel does nothing.
  commit(cx) {
    const edit = this.editing;
    if (!edit) return;
    this.editing = null;
    const text = this.edit.value().trim();
    const same = (x, j) => j === edit.index && x.text === edit.text; // list may have reloaded meanwhile
    if (text === edit.text) { cx.notify(); return; }
    this.update((xs) => (text ? xs.map((x, j) => (same(x, j) ? { ...x, text } : x)) : xs.filter((x, j) => !same(x, j))), cx);
  }

  cancel(cx) {
    this.editing = null;
    this.edit.blur(); cx.notify();
  }

  current() { return spaces().find((s) => s.active) ?? null; }

  render(cx) {
    const t = theme(), space = this.current();
    if (space && space.id !== this.space) this.load(space, cx);
    const stop = (_e, cx) => cx.stop_propagation();
    const open = this.items.filter((i) => !i.done).length;

    const row = (item, i) => h_flex().id(`item-${i}`).min_h(30).px(8).gap(9).items_center().rounded(6)
      .hover((s) => s.bg(t.hover)).on_mouse_down("left", stop)
      .child(div().id(`check-${i}`).size(15).flex_none().rounded(4).border_1()
        .border_color(item.done ? t.accent : t.input).bg(item.done ? t.accent : t.background)
        .flex().items_center().justify_center().text_size(10).text_color(t.accent_foreground)
        .on_click((_e, cx) => this.update((xs) => xs.map((x, j) => (j === i ? { ...x, done: !x.done } : x)), cx))
        .when(item.done, (el) => el.child("✓")))
      .child(this.editing?.index === i
        ? div().flex_1().min_w(0)
          .on_key_down((e, cx) => { if (e.key === "escape") { this.cancel(cx); cx.stop_propagation(); } })
          .child(Input.new(this.edit).h(24).px(6).rounded(5).border_1().border_color(t.accent).bg(t.background).text_size(13))
        : div().id(`text-${i}`).flex_1().min_w(0).text_size(13)
          .text_color(item.done ? t.dim : t.foreground).when(item.done, (el) => el.line_through())
          .on_click((e, cx) => { if (e.click_count === 2) this.startEdit(i, cx); })
          .child(item.text))
      .child(div().id(`del-${i}`).px(4).text_size(12).text_color(t.dim).hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.update((xs) => xs.filter((_x, j) => j !== i), cx))
        .child("×"));

    return v_flex().id("todo").track_focus(this.handle).size_full().min_h(0).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props()?.overlay); cx.stop_propagation(); } })
      .child(h_flex().h(40).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().text_size(13).font_semibold().child("To-do"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(space?.name ?? ""))
        .child(div().text_size(11).text_color(t.dim).child(`${open} open`))
        .child(div().id("close").px(4).text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", stop).on_click(() => closeOverlay(props()?.overlay)).child("×")))
      .child(div().p(10).flex_none().on_mouse_down("left", stop)
        .child(Input.new(this.input).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13)))
      .child(v_flex().id("items").flex_1().min_h(0).px(6).pb(8).overflow_y_scrollbar()
        .when(this.items.length === 0, (el) => el.child(div().p(12).text_size(12).text_color(t.dim).child("No tasks in this space.")))
        .children(this.items.map(row)))
      .when(Boolean(this.error), (el) => el.child(div().px(14).py(6).text_size(11).text_color(t.ansi1).border_t(1).border_color(t.border).child(this.error)))
      .when(this.items.some((i) => i.done), (el) => el.child(h_flex().h(34).flex_none().px(14).items_center().justify_end().border_t(1).border_color(t.border)
        .child(div().id("clear-done").text_size(11.5).text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", stop).on_click((_e, cx) => this.update((xs) => xs.filter((x) => !x.done), cx))
          .child("Clear done"))));
  }
}
