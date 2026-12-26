import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const { window } = new JSDOM("<!doctype html><body></body>");
globalThis.window = window;
globalThis.document = window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const { act, createElement, version } = await import("react");
const { createRoot } = await import("react-dom/client");
const rootEntry = await import("@cp949/japanpost-react");
const clientEntry = await import("@cp949/japanpost-react/client");

const address = {
  postalCode: "1000001",
  prefecture: "Tokyo",
  city: "Chiyoda-ku",
  town: "Chiyoda",
  address: "Tokyo Chiyoda-ku Chiyoda",
  provider: "japan-post",
};

const dataSource = {
  async lookupPostalCode(request) {
    assert.equal(request.postalCode, address.postalCode);
    return {
      elements: [address],
      totalElements: 1,
      pageNumber: request.pageNumber,
      rowsPerPage: request.rowsPerPage,
    };
  },
  async searchAddress() {
    assert.fail("Unexpected address search");
  },
};

for (const [entryName, { useJapanPostalCode }] of [
  ["root", rootEntry],
  ["/client", clientEntry],
]) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);

  function Lookup() {
    const { data, error, search } = useJapanPostalCode({ dataSource });
    if (error) throw error;
    return createElement(
      "button",
      { onClick: () => void search("100-0001") },
      data?.elements[0]?.address ?? "Lookup",
    );
  }

  await act(async () => root.render(createElement(Lookup)));
  const button = container.querySelector("button");
  assert.equal(button?.textContent, "Lookup");
  await act(async () => button.click());
  assert.equal(button.textContent, address.address);
  await act(async () => root.unmount());
  container.remove();
  console.log(`React ${version} ${entryName}: lookup passed`);
}

window.close();
