/*
 * FairTable brief import: paste or upload a CSV or JSON brief.
 * Parsing runs locally through FairTableCore. Public terms only.
 * A private limit field in the file rejects that row and its value
 * is never kept, echoed or written into the form. Applying a brief
 * fills the public brief fields and fires input events so the tab
 * session store in app.js carries the same values to later pages.
 */
(function () {
  "use strict";
  var core = window.FairTableCore;
  function el(id) { return document.getElementById(id); }
  if (!el("brief-import-text")) return;
  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  var FIELD_IDS = {
    title: "brief-title", deliverableCount: "brief-count",
    deliverable: "brief-deliverable", format: "brief-format",
    captions: "brief-captions", deadlineDays: "brief-deadline",
    revisions: "brief-revisions", usageDays: "brief-usage-days",
    usageType: "brief-usage-type", exclusivityDays: "brief-exclusivity",
    sourceFilesRequired: "brief-source-files", feedbackDays: "brief-feedback",
    cancellationRequired: "brief-cancellation"
  };
  var lastResult = null;

  function applyBrief(brief, rowNumber) {
    Object.keys(FIELD_IDS).forEach(function (key) {
      var node = el(FIELD_IDS[key]);
      if (!node || brief[key] === undefined) return;
      if (node.type === "checkbox") node.checked = brief[key] === true;
      else node.value = brief[key];
      node.dispatchEvent(new Event("input", { bubbles: true }));
      node.dispatchEvent(new Event("change", { bubbles: true }));
    });
    el("brief-import-output").insertAdjacentHTML("afterbegin",
      '<p class="judge-result"><strong>Applied row ' + esc(rowNumber) +
      " to the brief above.</strong> Check the fields, then set your private " +
      "maximum in the sealed field. The import carried public terms only.</p>");
    el("brief").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function render(result) {
    lastResult = result;
    var valid = result.rows.filter(function (row) { return row.ok; }).length;
    var html = '<p class="judge-result"><strong>' +
      (result.usable
        ? valid + " valid brief" + (valid === 1 ? "" : "s") + " read from " +
          result.format.toUpperCase() + "."
        : "No valid brief in that " + result.format.toUpperCase() + ".") +
      "</strong> " + result.errors.length + " error" +
      (result.errors.length === 1 ? "" : "s") + ", " + result.warnings.length +
      " warning" + (result.warnings.length === 1 ? "" : "s") + ".</p>";
    html += '<ul class="adversarial-list">' + result.rows.map(function (row) {
      var title = row.ok ? row.brief.title : "Not applied";
      var problems = row.errors.map(function (error) {
        return '<small class="import-error">Error, row ' + esc(error.row) +
          (error.field ? ", " + esc(error.field) : "") + ": " +
          esc(error.message) + "</small>";
      }).join("");
      var warnings = row.warnings.map(function (warning) {
        return "<small>Warning, row " + esc(warning.row) + ": " +
          esc(warning.message) + "</small>";
      }).join("");
      return "<li><strong>" + (row.ok ? "Valid" : "Rejected") + ", row " +
        esc(row.row) + ": " + esc(title) + "</strong>" +
        (row.ok
          ? "<small>" + esc(row.brief.deliverableCount) + " x " +
            esc(row.brief.deliverable) + ", " + esc(row.brief.format) + ", " +
            esc(row.brief.deadlineDays) + " day deadline, " +
            esc(row.brief.usageDays) + " days " +
            esc(row.brief.usageType.toLowerCase()) + " usage.</small>" +
            '<button type="button" class="btn btn-ghost import-apply" ' +
            'data-row="' + esc(row.row) + '">Apply row ' + esc(row.row) +
            " to the brief</button>"
          : "") + problems + warnings + "</li>";
    }).join("") + "</ul>";
    result.errors.filter(function (error) { return error.row === null; })
      .forEach(function (error) {
        html += '<p class="trace-note import-error">' + esc(error.message) + "</p>";
      });
    html += '<p class="trace-note">' + esc(result.note) + "</p>";
    el("brief-import-output").innerHTML = html;
    Array.prototype.forEach.call(
      el("brief-import-output").querySelectorAll(".import-apply"),
      function (button) {
        button.addEventListener("click", function () {
          var row = lastResult.rows.filter(function (entry) {
            return String(entry.row) === button.getAttribute("data-row") && entry.ok;
          })[0];
          if (row) applyBrief(row.brief, row.row);
        });
      });
    return result;
  }

  function parseAndApplyFirst() {
    var result = render(core.parseBriefImport(
      el("brief-import-text").value, el("brief-import-format").value));
    var first = result.rows.filter(function (row) { return row.ok; })[0];
    if (first) applyBrief(first.brief, first.row);
  }

  el("brief-import-parse").addEventListener("click", parseAndApplyFirst);
  el("brief-import-sample-csv").addEventListener("click", function () {
    el("brief-import-format").value = "csv";
    el("brief-import-text").value = core.SAMPLE_BRIEF_CSV;
    render(core.parseCsvBrief(core.SAMPLE_BRIEF_CSV));
  });
  el("brief-import-sample-json").addEventListener("click", function () {
    el("brief-import-format").value = "json";
    el("brief-import-text").value = core.SAMPLE_BRIEF_JSON;
    render(core.parseJsonBrief(core.SAMPLE_BRIEF_JSON));
  });
  el("brief-import-file").addEventListener("change", function () {
    var file = el("brief-import-file").files[0];
    if (!file) return;
    if (file.size > core.BRIEF_IMPORT_LIMITS.maxBytes) {
      el("brief-import-output").innerHTML =
        '<p class="judge-result"><strong>File refused.</strong> ' +
        "It is larger than 256 KB. Nothing was read or uploaded.</p>";
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || "");
      el("brief-import-text").value = text;
      var format = /\.json$/i.test(file.name) ? "json"
        : /\.csv$/i.test(file.name) ? "csv" : "auto";
      el("brief-import-format").value = format;
      render(core.parseBriefImport(text, format));
    };
    reader.onerror = function () {
      el("brief-import-output").innerHTML =
        '<p class="judge-result"><strong>File could not be read.</strong> ' +
        "Paste the CSV or JSON instead. Nothing was uploaded.</p>";
    };
    reader.readAsText(file);
  });
})();
