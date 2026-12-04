// CONSTANTS
const DEFAULT_SETTINGS = {
  currency: "₱",
  dark: false,
  charts: {
    salesChart: true,
    cupsoldChart: true,
    stockChart: true,
    stockTable: true
  }
};

const SETTINGS_KEY = "invenTrackSettings";
const ONLINE_CHANNELS = ["foodpanda", "grabfood"];
const LOW_STOCK_LEVEL = 20;

const VIEWS = ["dashboard", "inventory", "settings", "about"];

// DATA
let orders = [];
let inventory = [];
let dataReady = false;
let settings = loadSettings();

const charts = {
  sales: null,
  cups: null,
  stock: null
};

const $ = (id) => document.getElementById(id);

// CSV FUNCTIONS
async function loadCsv(url) {
  const response = await fetch(url, { cache: "no-store" });

  if (!response.ok) {
    throw new Error("Could not load " + url);
  }

  return parseCsv(await response.text());
}

function parseCsv(text) {
  const cleanText = text.replace(/^\uFEFF/, "").trim();

  if (!cleanText) return [];

  const lines = [];
  let row = [];
  let value = "";
  let insideQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const char = cleanText[i];
    const next = cleanText[i + 1];

    if (char === '"' && insideQuotes && next === '"') {
      value += '"';
      i++;
    } else if (char === '"') {
      insideQuotes = !insideQuotes;
    } else if (char === "," && !insideQuotes) {
      row.push(value.trim());
      value = "";
    } else if ((char === "\n" || char === "\r") && !insideQuotes) {
      if (char === "\r" && next === "\n") i++;

      row.push(value.trim());

      if (row.some((cell) => cell !== "")) {
        lines.push(row);
      }

      row = [];
      value = "";
    } else {
      value += char;
    }
  }

  row.push(value.trim());

  if (row.some((cell) => cell !== "")) {
    lines.push(row);
  }

  if (lines.length < 2) return [];

  const headers = lines[0].map((header) => header.trim());

  return lines.slice(1).map((cells) => {
    const result = {};

    headers.forEach((header, index) => {
      result[header] = (cells[index] || "").trim();
    });

    return result;
  });
}


// DATA CONVERSION
function toOrder(row) {
  return {
    Date: row["Date"] || "",
    Product: row["Variety"] || "",
    Branch: row["Branch"] || "",
    Order_Type: row["Order Type"] || "",
    Quantity: Number(row["Quantity"]) || 0,
    Total_Sales: Number(row["Total Sales"]) || 0
  };
}

function toInventoryRow(row) {
  const stock = Number(row["Stocks"]) || 0;

  return {
    Item: row["Item"] || "",
    Branch: row["Branch"] || "",
    Stock_on_Hand: stock
  };
}

// GENERAL HELPERS
function money(amount) {
  return settings.currency +
    Math.round(Number(amount) || 0).toLocaleString("en-US");
}

function shortDate(iso) {
  if (!iso) return "";

  return new Date(iso + "T00:00:00").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric"
  });
}

function longDate(iso) {
  if (!iso) return "";

  return new Date(iso + "T00:00:00").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function toIso(date) {
  return date.getFullYear() + "-" +
    String(date.getMonth() + 1).padStart(2, "0") + "-" +
    String(date.getDate()).padStart(2, "0");
}

function sumBy(rows, keyFn, valueFn) {
  const totals = new Map();

  rows.forEach((row) => {
    const key = keyFn(row);

    if (!key) return;

    totals.set(key, (totals.get(key) || 0) + valueFn(row));
  });

  return totals;
}

function normalize(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function sameBranch(a, b) {
  return normalize(a) === normalize(b);
}

function showError(message) {
  const main = document.querySelector("main");

  if (!main) return;

  const existing = main.querySelector(".error");
  if (existing) existing.remove();

  const box = document.createElement("div");
  box.className = "error";
  box.textContent = message;

  main.prepend(box);
}

function clearError() {
  const existing = document.querySelector("main .error");

  if (existing) existing.remove();
}

// CHART 
function applyChartTheme() {
  const css = getComputedStyle(document.documentElement);
  const get = (name) => css.getPropertyValue(name).trim();

  const theme = {
    accent: get("--accent"),
    accentSoft: get("--accent") + "26",   // same color at about 15% opacity
    text: get("--chart-text"),
    grid: get("--line")
  };

  if (typeof Chart !== "undefined") {
    Chart.defaults.color = theme.text;
    Chart.defaults.borderColor = theme.grid;
  }

  return theme;
}

function drawChart(oldChart, canvasId, config) {
  if (oldChart) {
    oldChart.destroy();
  }

  if (typeof Chart === "undefined") return null;

  const canvas = $(canvasId);

  if (!canvas) return null;

  return new Chart(canvas, config);
}


// DASHBOARD FILTERS
function getFilteredOrders() {
  const branch = $("branchFilter").value;
  const timeMode = $("timelineDropDown").value;

  let from = $("fromDate").value;
  let to = $("toDate").value;

  if (timeMode === "range" && from && to && from > to) {
    [from, to] = [to, from];

    $("fromDate").value = from;
    $("toDate").value = to;
  }

  return orders.filter((order) => {
    if (branch !== "all" && !sameBranch(order.Branch, branch)) {
      return false;
    }

    if (timeMode === "range") {
      if (from && order.Date < from) return false;
      if (to && order.Date > to) return false;
    }

    return true;
  });
}


// DASHBOARD
function renderDashboard() {
  if (!dataReady) return;

  const theme = applyChartTheme();
  const rows = getFilteredOrders();

  // KPI CALCULATIONS
  const revenue = rows.reduce(
    (sum, order) => sum + order.Total_Sales,
    0
  );

  const cups = rows.reduce(
    (sum, order) => sum + order.Quantity,
    0
  );

  const online = rows.filter((order) =>
    ONLINE_CHANNELS.includes(normalize(order.Order_Type))
  ).length;

  const count = rows.length;

  // KPI DISPLAY
  $("kpiRevenue").textContent = money(revenue);

  $("kpiRevenueSub").textContent = count
    ? money(revenue / count) + " per order"
    : "No orders";

  $("kpiTotalCupsSold").textContent =
    cups.toLocaleString("en-US");

  $("kpiTotalCupsSoldSub").textContent = count
    ? (cups / count).toFixed(1) + " cups per order"
    : "No orders";

  $("kpiOnlineOrders").textContent =
    online.toLocaleString("en-US");

  $("kpiOnlineOrdersSub").textContent = count
    ? Math.round((online / count) * 100) +
      "% of " + count.toLocaleString("en-US") + " orders"
    : "No orders";

  // SALES OVERTIME CHART
  const revenueByDate = sumBy(
    rows,
    (order) => order.Date,
    (order) => order.Total_Sales
  );

  const dates = [...revenueByDate.keys()].sort();

  const revenueValues = dates.map((date) =>
    revenueByDate.get(date)
  );

  charts.sales = drawChart(charts.sales, "salesChart", {
    type: "line",

    data: {
      labels: dates.map(shortDate),

      datasets: [{
        label: "Sales",
        data: revenueValues,
        borderColor: theme.accent,
        backgroundColor: theme.accentSoft,
        fill: true,
        tension: 0.25,
        pointRadius: dates.length > 45 ? 0 : 3,
        pointHoverRadius: 5
      }]
    },

    options: {
      maintainAspectRatio: false,

      interaction: {
        mode: "index",
        intersect: false
      },

      plugins: {
        legend: {
          display: false
        },

        tooltip: {
          callbacks: {
            title: (items) =>
              longDate(dates[items[0].dataIndex]),

            label: (item) =>
              " Sales: " + money(item.parsed.y)
          }
        }
      },

      scales: {
        y: {
          beginAtZero: true,
          ticks: {
            callback: (value) => money(value)
          }
        },

        x: {
          ticks: {
            maxTicksLimit: 10
          }
        }
      }
    }
  });

  // Bar chart: top 5 products by cups sold
  const cupsByProduct = sumBy(rows, (o) => o.Product, (o) => o.Quantity);
  const top5 = [...cupsByProduct.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  charts.cups = drawChart(charts.cups, "cupsoldChart", {
    type: "bar",

    data: {
      labels: top5.map((item) => item[0]),
      datasets: [{
        label: "Cups sold",
        data: top5.map((item) => item[1]),
        backgroundColor: [
            "#164E63",
            "#0E7490",
            "#0F9B9A",
            "#14B8A6",
            "#5EEAD4"
          ], 
        borderRadius: 4
      }]
    },

    options: {
      indexAxis: "y",
      maintainAspectRatio: false,

      plugins: {
        legend: {
          display: false
        },

        tooltip: {
          callbacks: {
            label: (item) =>
              " " + item.parsed.x.toLocaleString("en-US") + " cups"
          }
        }
      },

      scales: {
        x: {
          beginAtZero: true,
          title: {
            display: true,
            text: "Cups sold"
          }
        }
      }
    }
  });
}


// INVENTORY
function stockStatus(row) {
  const stock = Number(row.Stock_on_Hand) || 0;

  if (stock <= 0) return "out";
  if (stock <= LOW_STOCK_LEVEL) return "low";

  return "ok";
}

const STATUS_LABEL = {
  ok: "In stock",
  low: "Low",
  out: "Out"
};

function makeCell(text, className) {
  const td = document.createElement("td");

  td.textContent = text;

  if (className) {
    td.className = className;
  }

  return td;
}


// ADD / REMOVE STOCK
async function changeStock(row, amount) {
  if (!Number.isInteger(amount) || amount === 0) {
    alert("Please enter a valid stock quantity.");
    return;
  }

  if (row.Stock_on_Hand + amount < 0) {
    alert(
      "Remove value is greater than current stock amount. " +
      row.Item + " only has " + row.Stock_on_Hand + " left."
    );
    return;
  }

  try {
    const response = await fetch("/api/stock", {
      method: "POST",

      headers: {
        "Content-Type": "application/json"
      },

      body: JSON.stringify({
        item: row.Item,
        branch: row.Branch,
        change: amount
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Server error");
    }

    row.Stock_on_Hand = Number(data.stocks);

    renderInventory();

  } catch (error) {
    alert(
      "Could not save the stock change.\n\n" +
      "Make sure the server is running using node server.js.\n\n" +
      error.message
    );
  }
}


// INVENTORY DISPLAY
function renderInventory() {
  if (!dataReady) return;

  applyChartTheme();
  const branch = $("inventoryBranch").value;

  const rows = inventory
    .filter((row) => sameBranch(row.Branch, branch))
    .sort((a, b) =>
      a.Stock_on_Hand - b.Stock_on_Hand ||
      a.Item.localeCompare(b.Item)
    );

  // FIVE LOWEST STOCK ITEMS
  const lowest = rows.slice(0, 5);

  charts.stock = drawChart(charts.stock, "stockChart", {
    type: "bar",

    data: {
      labels: lowest.map((row) => row.Item),

      datasets: [{
        data: lowest.map((r) => r.Stock_on_Hand),
        backgroundColor: [
            "#5EEAD4",
            "#14B8A6",
            "#0F9B9A",
            "#0E7490",
            "#164E63"
          ],
        borderRadius: 4
      }]
    },

    options: {
      indexAxis: "y",
      maintainAspectRatio: false,

      plugins: {
        legend: {
          display: false
        },

        tooltip: {
          callbacks: {
            label: (item) =>
              " " + lowest[item.dataIndex].Stock_on_Hand + " on hand"
          }
        }
      },

      scales: {
        x: {
          beginAtZero: true,

          title: {
            display: true,
            text: "Stock on hand"
          }
        }
      }
    }
  });

  // STOCK TABLE
  const body = $("stockBody");
  body.textContent = "";

  rows.forEach((row) => {
    const tr = document.createElement("tr");

    tr.appendChild(makeCell(row.Item));
    tr.appendChild(makeCell(row.Branch));

    tr.appendChild(
      makeCell(
        row.Stock_on_Hand.toLocaleString("en-US"),
        "numAlignment"
      )
    );

    // STATUS
    const status = stockStatus(row);

    const statusCell = document.createElement("td");
    const badge = document.createElement("span");

    badge.className = "badge badge-" + status;
    badge.textContent = STATUS_LABEL[status];

    statusCell.appendChild(badge);
    tr.appendChild(statusCell);

    // ACTIONS
    const actions = document.createElement("td");
    actions.className = "numAlignment actionsCell";

    const quantity = document.createElement("input");

    quantity.type = "number";
    quantity.min = "1";
    quantity.step = "1";
    quantity.value = "0";
    quantity.setAttribute("aria-label", "Quantity");

    const readQuantity = () => Number(quantity.value);

    // ADD
    const addButton = document.createElement("button");

    addButton.type = "button";
    addButton.textContent = "+";

    addButton.addEventListener("click", () => {
      const amount = readQuantity();

      if (!Number.isInteger(amount) || amount <= 0) {
        alert("Enter a quantity of 1 or more.");
        return;
      }

      changeStock(row, amount);
    });

    // REMOVE
    const removeButton = document.createElement("button");

    removeButton.type = "button";
    removeButton.textContent = "-";

    removeButton.addEventListener("click", () => {
      const amount = readQuantity();

      if (!Number.isInteger(amount) || amount <= 0) {
        alert("Enter a quantity of 1 or more.");
        return;
      }

      if (amount > row.Stock_on_Hand) {
        alert(
          "Remove value is greater than current stock amount. " +
          row.Item + " only has " + row.Stock_on_Hand + " left."
        );
        return;
      }

      changeStock(row, -amount);
    });

    actions.append(
      quantity,
      " ",
      addButton,
      " ",
      removeButton
    );

    tr.appendChild(actions);
    body.appendChild(tr);
  });
}


// SETTINGS
function loadSettings() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(SETTINGS_KEY)
    ) || {};

    return {
      ...DEFAULT_SETTINGS,
      ...saved,

      charts: {
        ...DEFAULT_SETTINGS.charts,
        ...(saved.charts || {})
      }
    };

  } catch (error) {
    return {
      ...DEFAULT_SETTINGS,
      charts: { ...DEFAULT_SETTINGS.charts }
    };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify(settings)
    );
  } catch (error) {
    // Settings remain active for the current visit.
  }
}

function getToggle(key) {
  return key === "stockTable"
    ? document.querySelector("#view-settings #stockTableToggle")
    : document.querySelector('[data-chart="' + key + '"]');
}


// Finds the box (card) that holds a chart or the table, so the whole box can be hidden.
function getCard(key) {
  if (key === "stockTable") {
    const table = $("stockTable");
    return table ? table.closest(".barchart") : null;
  }

  const element = $(key);

  return element
    ? element.closest(".bigChart, .smallChart, .barchart")
    : null;
}

function applyVisibility() {
  Object.keys(settings.charts).forEach((key) => {
    const card = getCard(key);

    if (card) {
      card.hidden = !settings.charts[key];
    }
  });
}

function applySettings() {
  $("darkModeQuick").checked = settings.dark;

  document.documentElement.dataset.theme =
    settings.dark ? "dark" : "light";

  Object.keys(settings.charts).forEach((key) => {
    const checkbox = getToggle(key);

    if (checkbox) {
      checkbox.checked = settings.charts[key];
    }
  });

  applyVisibility();
}

// =====================================================
// Navigation (Dashboard, Inventory, Settings, About)
// =====================================================
function currentView() {
  const wanted = location.hash.replace("#", "");

  return VIEWS.includes(wanted) ? wanted : "dashboard";
}

function renderCurrentView() {
  if (!dataReady) return;

  const view = currentView();

  if (view === "dashboard") {
    renderDashboard();
  }

  if (view === "inventory") {
    renderInventory();
  }
}

// Moves the highlight pill behind the active link
function moveIndicator() {
  const indicator = document.querySelector(".nav-indicator");
  const active = document.querySelector("#navbar a.active");
  if (!indicator) return;

  // No pill when the open page is not in the navbar (for example Settings)
  if (!active) {
    indicator.style.width = "0";
    return;
  }

  indicator.style.width = active.offsetWidth + "px";
  indicator.style.height = active.offsetHeight + "px";
  indicator.style.left = active.offsetLeft + "px";
  indicator.style.top = active.offsetTop + "px";
}

function showView() {
  const view = currentView();

  document.querySelectorAll(".view").forEach((section) => {
    section.hidden = section.id !== "view-" + view;
  });

  document.querySelectorAll("#navbar a, #menuList a").forEach((link) => {
    const active = link.dataset.view === view;

    link.classList.toggle("active", active);

    if (active) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });

  moveIndicator();
  
  // Draw charts only when their page is visible
  renderCurrentView();
}


// ACCOUNT DROPDOWN (arrow in the navbar)
function closeUserMenu() {
  $("menuList").hidden = true;
  $("menuToggle").setAttribute("aria-expanded", "false");
}

function toggleUserMenu() {
  const open = $("menuList").hidden;

  $("menuList").hidden = !open;
  $("menuToggle").setAttribute("aria-expanded", String(open));
}


// LANDSCAPE PROMPT (phones only, asked after login)
function isPhonePortrait() {
  return window.matchMedia(
    "(pointer: coarse) and (max-width: 768px) and (orientation: portrait)"
  ).matches;
}

function askLandscape() {
  if (!isPhonePortrait()) return;

  $("landscapeText").textContent =
    "Charts display better on a wider screen. " +
    "Allow invenTrack to switch your screen to landscape?";
  $("landscapeYes").hidden = false;
  $("landscapeNo").textContent = "Not now";
  $("landscapePrompt").hidden = false;
}

async function lockLandscape() {
  try {
    // Most phone browsers only allow the lock while in full screen
    if (!document.fullscreenElement &&
        document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }

    if (screen.orientation && screen.orientation.lock) {
      await screen.orientation.lock("landscape");
      return true;
    }
  } catch (error) {
    // Not supported or blocked by the browser
  }

  return false;
}


// EVENT LISTENERS
function wireEvents() {
  // DARK MODE (switch is in Settings)
  $("darkModeQuick").addEventListener("change", () => {
    settings.dark = $("darkModeQuick").checked;
    saveSettings();
    applySettings();
    renderCurrentView();
  });

  // ACCOUNT DROPDOWN
  $("menuToggle").addEventListener("click", (event) => {
    event.stopPropagation();
    toggleUserMenu();
  });

  $("menuList").addEventListener("click", closeUserMenu);

  document.addEventListener("click", (event) => {
    if (!$("userMenu").contains(event.target)) closeUserMenu();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeUserMenu();
  });

  // LANDSCAPE PROMPT
  $("landscapeNo").addEventListener("click", () => {
    $("landscapePrompt").hidden = true;
  });

  $("landscapeYes").addEventListener("click", async () => {
    const ok = await lockLandscape();

    if (ok) {
      $("landscapePrompt").hidden = true;
      return;
    }

    // Browser cannot rotate by itself (for example iPhone Safari)
    $("landscapeText").textContent =
      "Your browser cannot rotate the screen for you. " +
      "Please turn your phone sideways.";
    $("landscapeYes").hidden = true;
    $("landscapeNo").textContent = "OK";
  });

  window.matchMedia("(orientation: landscape)").addEventListener("change", (event) => {
    if (event.matches) $("landscapePrompt").hidden = true;
  });

  window.addEventListener("resize", moveIndicator);
  window.addEventListener("load", moveIndicator);
  window.addEventListener("hashchange", showView);

  // DASHBOARD FILTERS
  $("branchFilter").addEventListener("change", renderDashboard);

  $("timelineDropDown").addEventListener("change", () => {
    $("rangeinput").hidden =
      $("timelineDropDown").value !== "range";

    renderDashboard();
  });

  $("fromDate").addEventListener("change", renderDashboard);
  $("toDate").addEventListener("change", renderDashboard);

  // INVENTORY FILTER
  $("inventoryBranch").addEventListener(
    "change",
    renderInventory
  );

  // CHART AND TABLE SETTINGS
  Object.keys(DEFAULT_SETTINGS.charts).forEach((key) => {
    const checkbox = getToggle(key);

    if (!checkbox) return;

    checkbox.addEventListener("change", () => {
      settings.charts[key] = checkbox.checked;

      saveSettings();
      applyVisibility();
      renderCurrentView();
    });
  });

}


// INITIALIZATION
async function init() {
  applySettings();
  wireEvents();
  showView();

  if (typeof Chart === "undefined") {
    showError(
      "Chart.js did not load. Check your internet connection."
    );
  }

  try {
    const [orderRows, inventoryRows] = await Promise.all([
      loadCsv("Data/Sales.csv"),
      loadCsv("Data/Stock.csv")
    ]);

    orders = orderRows.map(toOrder);

    // Stock.csv contains one current row per Item and Branch.
    inventory = inventoryRows.map(toInventoryRow);

    clearError();

  } catch (error) {
    showError(
      "Could not load Sales.csv or Stock.csv. " +
      "Start the project using node server.js and open " +
      "http://localhost:3000. Details: " + error.message
    );

    return;
  }

  // SET DASHBOARD DATE RANGE
  const dates = orders
    .map((order) => order.Date)
    .filter(Boolean)
    .sort();

  if (dates.length > 0) {
    const minDate = dates[0];
    const maxDate = dates[dates.length - 1];

    const start = new Date(maxDate + "T00:00:00");
    start.setDate(start.getDate() - 29);

    const defaultFrom =
      toIso(start) > minDate
        ? toIso(start)
        : minDate;

    ["fromDate", "toDate"].forEach((id) => {
      $(id).min = minDate;
      $(id).max = maxDate;
    });

    $("fromDate").value = defaultFrom;
    $("toDate").value = maxDate;
  }

  $("rangeinput").hidden =
    $("timelineDropDown").value !== "range";

  dataReady = true;

  showView();
}

init();


// INVENTRACK LOGIN FEATURE
// admin - admin123 , staff - staff123

(function () {
  const ACCOUNTS = [
    {
      username: "admin",
      password: "admin123",
      role: "Admin"
    },
    {
      username: "staff",
      password: "staff123",
      role: "Staff"
    }
  ];

  let currentUser = null;

  // LOGIN DESIGN
  const loginStyles = document.createElement("style");

  loginStyles.textContent = `
    #invenTrackLogin {
      position: fixed;
      inset: 0;
      z-index: 99999;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--bg, #f3f5f7);
      padding: 20px;
    }

    #invenTrackLogin .login-box {
      width: 100%;
      max-width: 450px;
      padding: 45px;
      background: var(--surface, white);
      border: 2px solid var(--accent, #0f6e66);
      border-radius: 14px;
      box-shadow: 0 8px 30px rgba(0,0,0,.08);
    }

    #invenTrackLogin h2 {
      margin: 0 0 8px;
      color: var(--ink, #1b2530);
      text-align: center;
    }

    #invenTrackLogin .login-subtitle {
      color: var(--muted, #5b6876);
      text-align: center;
      margin-bottom: 25px;
      font-size: 14px;
    }

    #invenTrackLogin label {
      display: block;
      margin: 14px 0 6px;
      color: var(--ink, #1b2530);
      font-size: 14px;
      font-weight: 600;
    }

    #invenTrackLogin input {
      width: 100%;
      height: 46px;
      box-sizing: border-box;
      padding: 0 12px;
      border: 1px solid var(--line, #dde3e9);
      border-radius: 7px;
      background: var(--field-bg, white);
      color: var(--ink, #1b2530);
      caret-color: var(--ink, #1b2530);
      font: inherit;
    }

    #invenTrackLogin button {
      width: 100%;
      height: 46px;
      margin-top: 22px;
      padding: 12px;
      border: none;
      border-radius: 7px;
      background: var(--accent, #0f6e66);
      color: white;
      font-weight: 600;
      cursor: pointer;
    }

    #invenTrackLogin .login-error {
      color: #c0392b;
      font-size: 13px;
      margin-top: 12px;
      text-align: center;
      min-height: 18px;
    }

  `;

  document.head.appendChild(loginStyles);

  // CREATE LOGIN SCREEN
  const loginScreen = document.createElement("div");

  loginScreen.id = "invenTrackLogin";

  loginScreen.innerHTML = `
    <div class="login-box">
      <h2>invenTrack</h2>
      <div class="login-subtitle">
        Inventory Tracking and Sales Analytics System
      </div>

      <form id="invenTrackLoginForm">
        <label for="loginUsername">Username</label>
        <input
          type="text"
          id="loginUsername"
          placeholder="Enter username"
          autocomplete="username"
          required
        >

        <label for="loginPassword">Password</label>
        <input
          type="password"
          id="loginPassword"
          placeholder="Enter password"
          autocomplete="current-password"
          required
        >

        <button type="submit">Log In</button>
        <div class="login-error" id="loginError"></div>
      </form>
    </div>
  `;

  document.body.appendChild(loginScreen);

  // SHOW THE ACCOUNT DROPDOWN (role label, Settings, Logout)
function addUserControls() {
    const menu = document.getElementById("userMenu");

    if (menu) menu.hidden = false;
}

  // ROLE PERMISSIONS
function applyRolePermissions() {
    const settingsLink = document.getElementById("menuSettings");

    if (settingsLink) {
        settingsLink.hidden = currentUser.role !== "Admin";
    }

    if (currentUser.role === "Staff" &&
        location.hash === "#settings") {
        location.hash = "#dashboard";
    }

    const userLabel = document.getElementById("invenTrackUser");

    if (userLabel) {
        userLabel.textContent = currentUser.role;
    }
}

  // LOGIN
  document.getElementById("invenTrackLoginForm")
    .addEventListener("submit", function (event) {
      event.preventDefault();

      const username = document.getElementById("loginUsername")
        .value.trim();

      const password = document.getElementById("loginPassword")
        .value;

      const account = ACCOUNTS.find((user) =>
        user.username === username &&
        user.password === password
      );

      if (!account) {
        document.getElementById("loginError").textContent =
          "Invalid username or password.";

        return;
      }

      currentUser = account;

      sessionStorage.setItem(
        "invenTrackUser",
        JSON.stringify({
          username: account.username,
          role: account.role
        })
      );

      loginScreen.style.display = "none";

      addUserControls();
      applyRolePermissions();

      if (typeof showView === "function") {
        showView();
      }

      // Phones only: ask to switch to landscape so charts fit
      if (typeof askLandscape === "function") {
        askLandscape();
      }
    });

  // LOGOUT
  document.getElementById("invenTrackLogout")
    .addEventListener("click", logout);

  function logout() {
    sessionStorage.removeItem("invenTrackUser");
    currentUser = null;

    const menu = document.getElementById("userMenu");

    if (menu) menu.hidden = true;

    if (typeof closeUserMenu === "function") closeUserMenu();

    const settingsLink = document.getElementById("menuSettings");

    if (settingsLink) settingsLink.hidden = false;

    loginScreen.style.display = "flex";

    document.getElementById("loginUsername").value = "";
    document.getElementById("loginPassword").value = "";
    document.getElementById("loginError").textContent = "";

    location.hash = "#dashboard";
  }

  // RESTORE SESSION
  try {
    const saved = JSON.parse(
      sessionStorage.getItem("invenTrackUser")
    );

    if (saved) {
      const account = ACCOUNTS.find((user) =>
        user.username === saved.username &&
        user.role === saved.role
      );

      if (account) {
        currentUser = account;
        loginScreen.style.display = "none";

        addUserControls();
        applyRolePermissions();
      } else {
        sessionStorage.removeItem("invenTrackUser");
      }
    }
  } catch (error) {
    sessionStorage.removeItem("invenTrackUser");
  }

  // PREVENT STAFF FROM OPENING SETTINGS THROUGH URL
  window.addEventListener("hashchange", function () {
    if (
      currentUser &&
      currentUser.role === "Staff" &&
      location.hash === "#settings"
    ) {
      location.hash = "#dashboard";
    }
  });

})();