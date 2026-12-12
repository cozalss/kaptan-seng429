import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MarketChart, type MarketChartProps } from "./market-chart";
import { RangeTabs } from "./range-tabs";
import { tipAlign } from "./kap-markers";
import type { ChartEvent } from "./kap-events";

const tl = (n: number) => `${n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0₺`;
const at = (hhmm: string) => `2026-12-11T${hhmm}:00+03:00`;
const points = [
  { t: at("10:00"), v: 100 },
  { t: at("10:05"), v: 102 },
  { t: at("10:10"), v: 99 },
  { t: at("10:15"), v: 104 },
  { t: at("10:20"), v: 105 },
];
const events: ChartEvent[] = [
  { t: at("10:07"), disclosure_index: 41, title: "Pay geri alım programı kapsamında işlemler", event_type: "E1" },
  { t: at("09:15"), disclosure_index: 40, title: "Özel durum açıklaması (genel)", event_type: "IGNORE" },
];

function setup(over: Partial<MarketChartProps> = {}) {
  const props: MarketChartProps = {
    range: "1g",
    points,
    prevClose: 98,
    latest: { t: at("10:22"), v: 105 },
    fmt: tl,
    alwaysOpen: false,
    emptyText: "Bu dönem için çizecek kadar fiyat yok.",
    ...over,
  };
  return render(<MarketChart {...props} />);
}

describe("MarketChart", () => {
  it("reads the range's change over the line and offers the line as a slider at its latest point", () => {
    setup();
    expect(screen.getByText("Bugün, dünkü kapanışa göre")).toBeInTheDocument();
    expect(screen.getByText("+%7,14 (+7,00 ₺)")).toHaveClass("text-gain");
    const slider = screen.getByRole("slider", { name: "Fiyat çizgisi, 1 gün" });
    expect(slider).toHaveAttribute("aria-valuenow", "4");
    expect(slider).toHaveAttribute("aria-valuetext", "10:20 · 105,00\u00a0₺ · dünkü kapanışa göre +%7,14");
    expect(screen.getByText(/^Bugünün fiyat çizgisi: 100,00/)).toBeInTheDocument();
    expect(screen.getByText("Dünkü kapanış")).toBeInTheDocument();
  });

  it("scrubs with the keys, shows the point in the readout and lets go with Escape", async () => {
    const user = userEvent.setup({ delay: null });
    setup();
    const slider = screen.getByRole("slider");
    slider.focus();
    await user.keyboard("{ArrowLeft}");
    expect(slider).toHaveAttribute("aria-valuenow", "3");
    expect(screen.getByText("10:15 · 104,00 ₺ · dünkü kapanışa göre +%6,12")).toBeInTheDocument();
    await user.keyboard("{Home}");
    expect(slider).toHaveAttribute("aria-valuetext", "10:00 · 100,00\u00a0₺ · dünkü kapanışa göre +%2,04");
    await user.keyboard("{Escape}");
    expect(slider).toHaveAttribute("aria-valuenow", "4");
    expect(screen.getByText("Bugün, dünkü kapanışa göre")).toBeInTheDocument();
  });

  it("follows a mouse and announces a finished touch scrub once", () => {
    setup();
    const slider = screen.getByRole("slider");
    slider.getBoundingClientRect = () => ({ left: 0, width: 640, top: 0, height: 240, right: 640, bottom: 240, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerMove(slider, { pointerType: "mouse", clientX: 8 });
    expect(slider).toHaveAttribute("aria-valuenow", "0");
    fireEvent.pointerLeave(slider, { pointerType: "mouse" });
    expect(slider).toHaveAttribute("aria-valuenow", "4");
    fireEvent.pointerDown(slider, { pointerType: "touch", clientX: 320 });
    expect(slider).toHaveAttribute("aria-valuenow", "2");
    fireEvent.pointerMove(slider, { pointerType: "touch", clientX: 470 });
    fireEvent.pointerUp(slider, { pointerType: "touch", clientX: 470 });
    expect(screen.getByText("10:15 · 104,00 ₺ · dünkü kapanışa göre +%6,12")).toHaveAttribute("aria-live", "polite");
    expect(slider).toHaveAttribute("aria-valuenow", "4");
    fireEvent.pointerDown(slider, { pointerType: "touch", clientX: 10 });
    fireEvent.pointerCancel(slider);
    expect(slider).toHaveAttribute("aria-valuenow", "4");
  });

  it("announces a second touch scrub that ends on the same point again (the live text changes)", () => {
    setup();
    const slider = screen.getByRole("slider");
    slider.getBoundingClientRect = () => ({ left: 0, width: 640, top: 0, height: 240, right: 640, bottom: 240, x: 0, y: 0, toJSON: () => ({}) });
    const live = () => document.querySelector<HTMLElement>("[aria-live='polite']");
    fireEvent.pointerDown(slider, { pointerType: "touch", clientX: 470 });
    fireEvent.pointerUp(slider, { pointerType: "touch", clientX: 470 });
    const first = live()?.textContent;
    fireEvent.pointerDown(slider, { pointerType: "touch", clientX: 470 });
    fireEvent.pointerUp(slider, { pointerType: "touch", clientX: 470 });
    const second = live()?.textContent;
    expect(first).toMatch(/^10:15 · 104,00/);
    expect(second?.trim()).toBe(first?.trim());
    expect(second).not.toBe(first);
  });

  it("draws a line with a missing price by leaving that price out", () => {
    const { container } = setup({ points: [...points.slice(0, 2), { t: at("10:12"), v: Number.NaN }, ...points.slice(2)] });
    expect(screen.getByRole("slider")).toHaveAttribute("aria-valuemax", "4");
    expect(container.innerHTML).not.toMatch(/NaN/);
  });

  it("hangs KAP disclosures under the axis; focus opens the note with KAPtan's class and the reaction", async () => {
    const user = userEvent.setup({ delay: null });
    setup({ events });
    const rail = screen.getByRole("list", { name: "Çizgideki KAP duyuruları" });
    const pins = within(rail).getAllByRole("button");
    expect(pins).toHaveLength(2);
    const buyback = within(rail).getByRole("button", { name: "KAP duyurusu: Pay geri alım programı kapsamında işlemler" });
    await user.click(buyback);
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("KAPtan: Şirket kendi payını aldı");
    expect(tip).toHaveTextContent("Yayımlandığından beri +%6,06");
    expect(tip).toHaveTextContent("İlk fiyat 10:10 · 99,00 ₺, şimdi 105,00 ₺");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    await user.hover(within(rail).getByRole("button", { name: "KAP duyurusu: Özel durum açıklaması (genel)" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent("KAPtan: Önemsiz bulundu");
  });

  it("shares one pin between disclosures that would overlap, and lists them newest first", async () => {
    const user = userEvent.setup({ delay: null });
    const crowd: ChartEvent[] = Array.from({ length: 6 }, (_, i) => ({ t: at(`10:1${6 + Math.min(i, 3)}`), disclosure_index: 50 + i, title: `Duyuru ${i}`, event_type: i === 0 ? "E4" : null }));
    setup({ events: crowd });
    const pin = screen.getByRole("button", { name: "6 KAP duyurusu" });
    await user.click(pin);
    const tip = screen.getByRole("tooltip");
    expect(tip).toHaveTextContent("ve 2 duyuru daha");
    expect(tip).toHaveTextContent("KAPtan: Henüz sınıflanmadı");
    expect(within(tip).getAllByText(/^Duyuru/).map((n) => n.textContent)).toEqual(["Duyuru 5", "Duyuru 4", "Duyuru 3", "Duyuru 2"]);
  });

  it("draws a crypto day against 24 hours ago", () => {
    setup({ alwaysOpen: true });
    expect(screen.getByText("Son 24 saatte")).toBeInTheDocument();
    expect(screen.getByText("24 saat önce")).toBeInTheDocument();
  });

  it("says why there is no line, at the line's own height", () => {
    setup({ points: [points[0]!], note: "Not" });
    expect(screen.getByText("Bu dönem için çizecek kadar fiyat yok.")).toBeInTheDocument();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByText("Not")).toBeNull();
  });

  it("waits quietly while the range loads", () => {
    setup({ points: null });
    expect(screen.getByRole("status")).toHaveTextContent("Fiyat çizgisi geliyor…");
  });

  it("offers a retry when the range could not be loaded", async () => {
    const user = userEvent.setup({ delay: null });
    const onRetry = vi.fn();
    setup({ points: null, error: "Ağ hatası", onRetry });
    expect(screen.getByRole("alert")).toHaveTextContent("Bu dönemin çizgisini şu an getiremedim.");
    await user.click(screen.getByRole("button", { name: "Yeniden dene" }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("prints a note under a short history", () => {
    setup({ range: "5y", prevClose: null, note: "Çizgi 11 Aralık 2026 tarihinde başlıyor; daha eskisi yok." });
    expect(screen.getByText("Çizgi 11 Aralık 2026 tarihinde başlıyor; daha eskisi yok.")).toBeInTheDocument();
    expect(screen.getByText("Başta")).toBeInTheDocument();
  });
});

describe("RangeTabs", () => {
  it("presses the range on screen and reports a new pick", async () => {
    const user = userEvent.setup({ delay: null });
    const onChange = vi.fn();
    render(<RangeTabs value="1g" onChange={onChange} />);
    const group = screen.getByRole("group", { name: "Dönem" });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(["1G", "1H", "1A", "3A", "1Y", "5Y"]);
    expect(within(group).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["1G, 1 gün", "1H, 1 hafta", "1A, 1 ay", "3A, 3 ay", "1Y, 1 yıl", "5Y, 5 yıl"]);
    expect(within(group).getByRole("button", { name: /^1G/ })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(group).getByRole("button", { name: "1H, 1 hafta" }));
    expect(onChange).toHaveBeenCalledWith("1h");
  });
});

describe("where a pin's note opens", () => {
  it("opens beside the pin on a wide plot, away from the guide", () => {
    expect(tipAlign(500, 640)).toBe("left");
    expect(tipAlign(100, 640)).toBe("right");
  });

  it("spans the whole chart on a narrow plot, wherever the pin is", () => {
    expect(tipAlign(20, 200)).toBe("span");
    expect(tipAlign(100, 200)).toBe("span");
    expect(tipAlign(190, 200)).toBe("span");
  });
});
