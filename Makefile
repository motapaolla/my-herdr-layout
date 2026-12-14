SHELL      := /bin/bash
HERDR_HOME ?= $(HOME)/.config/herdr-app
NAME       := my-herdr
LAYOUT     := $(HERDR_HOME)/layouts/$(NAME).json

.PHONY: help install mods rebuild check ids status show test uninstall

help:
	@echo "Setup:    install    create $(NAME) (first time), install mods and build it"
	@echo "          mods       check and copy this repo's mods (mods/*) into Herdr"
	@echo "Change:   ids        list node ids of Herdr's layout (where things can go)"
	@echo "          check      dry run: build to a temp file, touch nothing"
	@echo "          rebuild    rebuild $(NAME) from Herdr's layout + layout/additions.jq"
	@echo "Inspect:  status     layout shown, version it was built from, errors, Changes upstream"
	@echo "          test       run the tests of our mods"
	@echo "          show       switch the window to $(NAME)"
	@echo "Remove:   uninstall  switch back to main and delete $(NAME)"

# ---- Setup ----------------------------------------------------------------

# layout.clone runs only the first time: it copies the Look choices of main
# (pane gaps, sidebar button, space marks) to the new layout and shows it.
install:
	@if [ ! -f "$(LAYOUT)" ]; then \
		herdr-app do layout.clone '{"name":"main","as":"$(NAME)"}'; \
	fi
	@$(MAKE) --no-print-directory mods rebuild

# Each mod is checked before it is copied; the To-do lists live in ~/.config/herdr-todo,
# the Kanban boards in ~/.config/herdr-kanban.
mods:
	@mkdir -p "$(HOME)/.config/herdr-todo" "$(HOME)/.config/herdr-kanban"
	@for dir in mods/*/; do \
		name="$$(basename "$$dir")"; \
		herdr-app check "$$dir" >/dev/null || { herdr-app check "$$dir"; exit 1; }; \
		mkdir -p "$(HERDR_HOME)/mods/$$name" && cp -R "$$dir". "$(HERDR_HOME)/mods/$$name/"; \
		echo "installed mod $$name"; \
	done

# ---- Change ---------------------------------------------------------------

ids:
	@jq -r '.. | objects | select(has("id")) | "\(.id)\t\(.type)\(if .content.mod then "\t" + .content.mod else "" end)"' \
		"$(HERDR_HOME)/layouts/main.json" | column -t -s "$$(printf '\t')"

check:
	@tmp="$$(mktemp)"; trap 'rm -f "$$tmp"' EXIT; \
	LAYOUT_OUT="$$tmp" ./scripts/build-layout.sh >/dev/null || exit 1; \
	echo "ok: additions apply to Herdr's current layout"; \
	if [ ! -f "$(LAYOUT)" ]; then echo "$(NAME) not installed yet: run make install"; \
	elif diff <(jq -S . "$(LAYOUT)") <(jq -S . "$$tmp"); then echo "no change against the installed $(NAME)"; \
	fi

rebuild:
	@./scripts/build-layout.sh
	@sleep 2; $(MAKE) --no-print-directory status

# ---- Inspect --------------------------------------------------------------

status:
	@echo "shown:      $$(herdr-app status | jq -r .layout)"
	@echo "herdr:      $$(herdr-app --version | awk '{print $$NF}')"
	@echo "built from: $$(jq -r '.cloned_from.version // "not installed"' "$(LAYOUT)" 2>/dev/null || echo 'not installed')"
	@echo "errors:     $$(herdr-app status | jq -c .errors)"
	@if cmp -s "$(HERDR_HOME)/mods/changes/main.js" upstream/changes-main.js; then \
		echo "changes:    my-changes matches Herdr's current Changes"; \
	else \
		echo "changes:    Herdr updated its Changes mod: diff upstream/changes-main.js against $(HERDR_HOME)/mods/changes/main.js and bring the changes to mods/my-changes"; \
	fi
	@if cmp -s "$(HERDR_HOME)/mods/sheet-tabs/main.js" upstream/sheet-tabs-main.js; then \
		echo "tabs:       my-sheet-tabs matches Herdr's current tab row"; \
	else \
		echo "tabs:       Herdr updated its tab row: diff upstream/sheet-tabs-main.js against $(HERDR_HOME)/mods/sheet-tabs/main.js and bring the changes to mods/my-sheet-tabs"; \
	fi
	@if [ -f "$(HERDR_HOME)/layouts/$(NAME).error" ]; then \
		echo "layout error:"; cat "$(HERDR_HOME)/layouts/$(NAME).error"; exit 1; \
	fi

show:
	@herdr-app do layout.switch '{"name":"$(NAME)"}'

test:
	@node --test tests/*.test.js

# ---- Remove ---------------------------------------------------------------

uninstall:
	@if [ "$$(herdr-app status | jq -r .layout)" = "$(NAME)" ]; then \
		herdr-app do layout.switch '{"name":"main"}'; \
	fi
	@rm -f "$(LAYOUT)" "$(HERDR_HOME)/layouts/$(NAME).error"
	@echo "removed $(NAME)"
