(function () {
    "use strict";

    const fileCache = new WeakMap();

    function isFileInput(element) {
        return element instanceof HTMLInputElement
            && element.type === "file";
    }

    function saveFiles(input) {
        fileCache.set(input, Array.from(input.files));
    }

    function restoreFiles(input) {
        const files = fileCache.get(input);

        if (!files || files.length === 0) {
            return false;
        }

        const transfer = new DataTransfer();

        files.forEach(function (file) {
            transfer.items.add(file);
        });

        input.files = transfer.files;
        return true;
    }

    // 打开文件选择窗口之前，备份当前文件
    document.addEventListener("click", function (event) {
        const input = event.target;

        if (!isFileInput(input)) {
            return;
        }

        saveFiles(input);
    }, true);

    // 在业务 change 事件之前处理
    document.addEventListener("change", function (event) {
        const input = event.target;

        if (!isFileInput(input)) {
            return;
        }

        if (input.files.length > 0) {
            // 用户重新选择了文件
            saveFiles(input);
        } else {
            // 文件可能因取消选择而丢失
            if (restoreFiles(input)) {
                event.stopImmediatePropagation();
            }
        }
    }, true);

    // 兼容浏览器的 cancel 事件
    document.addEventListener("cancel", function (event) {
        const input = event.target;

        if (!isFileInput(input)) {
            return;
        }

        if (input.files.length === 0) {
            restoreFiles(input);
        }
    }, true);

    // 表单重置时清除对应缓存
    document.addEventListener("reset", function (event) {
        const form = event.target;

        if (!(form instanceof HTMLFormElement)) {
            return;
        }

        setTimeout(function () {
            Array.from(form.elements).forEach(function (input) {
                if (isFileInput(input)) {
                    saveFiles(input);
                }
            });
        }, 0);
    }, true);

    // 提供共通操作接口
    window.CommonFileInput = {
        clear: function (input) {
            if (!isFileInput(input)) {
                return;
            }

            fileCache.delete(input);
            input.value = "";

            input.dispatchEvent(
                new Event("change", { bubbles: true })
            );
        }
    };
})();
