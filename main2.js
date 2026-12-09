
/**
 * File Input Guard
 *
 * Purpose:
 * Prevent previously selected files from being lost
 * when the native file selection dialog is cancelled.
 *
 * Target:
 * Microsoft Edge 137 / Chromium-based browsers.
 *
 * Dependencies:
 * None.
 */
(function (window, document) {
    "use strict";

    // Prevent duplicate initialization.
    if (window.CommonFileInputGuard) {
        return;
    }

    const CONFIG = Object.freeze({
        enabled: true,
        debug: false,
        ignoreAttribute: "data-file-guard-ignore"
    });

    // Each input element has its own selection session.
    const sessions = new WeakMap();

    // Used only to identify a restored input event
    // followed by a native change event.
    const restoredInputs = new WeakMap();

    let enabled = CONFIG.enabled;
    let generation = 0;

    function debug(message, error) {
        if (!CONFIG.debug) {
            return;
        }

        try {
            console.debug("[FileInputGuard]", message, error || "");
        } catch (_) {
            // Logging must not affect business logic.
        }
    }

    /**
     * Check whether an element is a supported file input.
     */
    function isFileInput(element) {
        return element instanceof window.HTMLInputElement
            && element.type === "file";
    }

    /**
     * Determine whether this input should be protected.
     */
    function shouldProtect(input) {
        return enabled
            && isFileInput(input)
            && !input.disabled
            && !input.hasAttribute(CONFIG.ignoreAttribute);
    }

    /**
     * Check whether the browser supports file restoration.
     */
    function isSupported() {
        try {
            if (typeof window.DataTransfer !== "function") {
                return false;
            }

            if (typeof window.File !== "function") {
                return false;
            }

            const input = document.createElement("input");
            input.type = "file";

            const transfer = new window.DataTransfer();

            transfer.items.add(
                new window.File(["test"], "test.txt", {
                    type: "text/plain"
                })
            );

            input.files = transfer.files;

            return input.files.length === 1
                && input.files[0].name === "test.txt";

        } catch (error) {
            debug("File restoration is not supported.", error);
            return false;
        }
    }

    const supported = isSupported();

    /**
     * Obtain an independent snapshot of File objects.
     *
     * Do not store FileList directly because its contents
     * may change when the browser updates the input.
     */
    function snapshotFiles(input) {
        return Array.from(input.files || []);
    }

    /**
     * Restore the original File objects.
     *
     * No synthetic input/change event is dispatched.
     */
    function restoreFiles(input, files) {
        if (!supported || !files || files.length === 0) {
            return false;
        }

        try {
            if (!shouldProtect(input) || !input.isConnected) {
                return false;
            }

            // Never overwrite a newly selected file.
            if (input.files.length !== 0) {
                return false;
            }

            // Avoid restoring multiple files into
            // an input whose multiple attribute was removed.
            if (!input.multiple && files.length > 1) {
                return false;
            }

            const transfer = new window.DataTransfer();

            files.forEach(function (file) {
                transfer.items.add(file);
            });

            input.files = transfer.files;

            return input.files.length === files.length;

        } catch (error) {
            debug("Failed to restore files.", error);
            return false;
        }
    }

    /**
     * Clear all temporary state for one input.
     */
    function invalidate(input) {
        sessions.delete(input);
        restoredInputs.delete(input);
    }

    /**
     * Begin a file selection session.
     *
     * Only inputs that already contain files need protection.
     */
    function beginSession(input) {
        invalidate(input);

        if (!supported || !shouldProtect(input)) {
            return;
        }

        const files = snapshotFiles(input);

        if (files.length === 0) {
            return;
        }

        sessions.set(input, {
            files: files,
            form: input.form,
            generation: generation
        });

        debug("File selection session started.");
    }

    /**
     * Obtain the current valid session.
     */
    function getSession(input) {
        const session = sessions.get(input);

        if (!session) {
            return null;
        }

        if (session.generation !== generation
                || session.form !== input.form
                || !input.isConnected
                || !shouldProtect(input)) {

            invalidate(input);
            return null;
        }

        return session;
    }

    /**
     * Handle activation of the native file picker.
     *
     * Capture phase is used to obtain the original files
     * before normal target/bubbling event handlers.
     */
    function onClick(event) {
        const input = event.target;

        if (!isFileInput(input)) {
            return;
        }

        // Do not reject synthetic click events:
        // existing applications may use input.click()
        // or jQuery to open the native file picker.
        beginSession(input);
    }

    /**
     * Handle native input events.
     *
     * Chromium may dispatch input before change.
     * Restore at the earliest relevant event.
     */
    function onInput(event) {
        const input = event.target;

        if (!isFileInput(input)) {
            return;
        }

        if (!event.isTrusted) {
            // Application-generated events must not
            // trigger restoration.
            invalidate(input);
            return;
        }

        const session = getSession(input);

        if (!session) {
            return;
        }

        if (input.files.length > 0) {
            // A new file has been selected.
            // Preserve the original event flow.
            invalidate(input);
            return;
        }

        // End the session before attempting restoration.
        sessions.delete(input);

        if (!restoreFiles(input, session.files)) {
            return;
        }

        const marker = {
            generation: generation,
            form: input.form
        };

        restoredInputs.set(input, marker);

        // A native change event normally follows input.
        // Remove the marker at the next timer opportunity
        // to avoid affecting later unrelated operations.
        window.setTimeout(function () {
            if (restoredInputs.get(input) === marker) {
                restoredInputs.delete(input);
            }
        }, 0);

        // Suppress only the native empty-file event
        // that was successfully repaired.
        event.stopImmediatePropagation();

        debug("Files restored during input event.");
    }

    /**
     * Handle native change events.
     */
    function onChange(event) {
        const input = event.target;

        if (!isFileInput(input)) {
            return;
        }

        if (!event.isTrusted) {
            invalidate(input);
            return;
        }

        const marker = restoredInputs.get(input);

        if (marker) {
            restoredInputs.delete(input);

            if (shouldProtect(input)
                    && marker.generation === generation
                    && marker.form === input.form
                    && input.files.length > 0) {

                // Suppress the corresponding change event
                // after successful restoration in onInput.
                event.stopImmediatePropagation();
                return;
            }
        }

        const session = getSession(input);

        if (!session) {
            return;
        }

        sessions.delete(input);

        if (input.files.length > 0) {
            // Normal file selection.
            return;
        }

        if (restoreFiles(input, session.files)) {
            event.stopImmediatePropagation();
            debug("Files restored during change event.");
        }
    }

    /**
     * Handle the native cancel event.
     */
    function onCancel(event) {
        const input = event.target;

        if (!isFileInput(input)) {
            return;
        }

        if (!event.isTrusted) {
            invalidate(input);
            return;
        }

        const session = getSession(input);

        invalidate(input);

        if (!session) {
            return;
        }

        if (input.files.length === 0) {
            restoreFiles(input, session.files);
        }

        // Preserve the native cancel event.
        // Existing business cancel handlers may still run.
    }

    /**
     * Invalidate sessions when files are dropped.
     *
     * Drag-and-drop must not restore an unrelated
     * previous selection session.
     */
    function onDrop(event) {
        const input = event.target;

        if (isFileInput(input)) {
            invalidate(input);
        }
    }

    /**
     * Clear selection sessions associated with a form.
     *
     * Does not modify the form or its actual files.
     */
    function invalidateForm(form) {
        if (!(form instanceof window.HTMLFormElement)) {
            return;
        }

        Array.from(form.elements).forEach(function (element) {
            if (isFileInput(element)) {
                invalidate(element);
            }
        });
    }

    function onReset(event) {
        invalidateForm(event.target);
    }

    function onSubmit(event) {
        invalidateForm(event.target);
    }

    /**
     * Invalidate sessions when leaving/restoring a page.
     */
    function invalidateAll() {
        generation++;
    }

    /**
     * Isolate unexpected exceptions in common handlers.
     */
    function safe(handler) {
        return function (event) {
            try {
                handler(event);
            } catch (error) {
                if (isFileInput(event.target)) {
                    invalidate(event.target);
                }

                debug("Unexpected event handling error.", error);
            }
        };
    }

    /**
     * Explicit application-level file clearing.
     *
     * notify defaults to false to preserve the normal
     * behavior of assigning input.value = "".
     */
    function clear(input, notify) {
        if (!isFileInput(input)) {
            return false;
        }

        invalidate(input);

        input.value = "";

        if (notify === true) {
            input.dispatchEvent(
                new window.Event("change", {
                    bubbles: true
                })
            );
        }

        return true;
    }

    /**
     * Public API.
     */
    window.CommonFileInputGuard = Object.freeze({
        version: "1.0.0",

        isSupported: function () {
            return supported;
        },

        isEnabled: function () {
            return enabled && supported;
        },

        enable: function () {
            enabled = true;
        },

        disable: function () {
            enabled = false;
            invalidateAll();
        },

        invalidate: function (input) {
            if (isFileInput(input)) {
                invalidate(input);
            }
        },

        clear: clear,

        invalidateForm: invalidateForm,

        invalidateAll: invalidateAll
    });

    // Unsupported browsers retain their native behavior.
    if (!supported) {
        return;
    }

    // Event delegation: no per-input initialization.
    document.addEventListener("click", safe(onClick), true);
    document.addEventListener("input", safe(onInput), true);
    document.addEventListener("change", safe(onChange), true);
    document.addEventListener("cancel", safe(onCancel), true);
    document.addEventListener("drop", safe(onDrop), true);
    document.addEventListener("reset", safe(onReset), true);
    document.addEventListener("submit", safe(onSubmit), true);

    window.addEventListener("pagehide", invalidateAll);
    window.addEventListener("pageshow", invalidateAll);

})(window, document);
