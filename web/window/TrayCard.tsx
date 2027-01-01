/** The card beside the tray: which phones and tablets show the panel now. */
import { Card, Hint } from "@noah/ui";
import { Usb, Wifi } from "@noah/ui/signs";
import { deck } from "@noah/ui/statues/deck";
import { useEffect, useState } from "react";
import { api, type Overview } from "./api";
import { words } from "./i18n";

export function TrayCard() {
  const [overview, setOverview] = useState<Overview | null>(null);
  useEffect(() => {
    const load = () => { if (!document.hidden) void api.overview().then(setOverview); };
    load();
    window.addEventListener("focus", load);
    const timer = setInterval(load, 2000);
    return () => { clearInterval(timer); window.removeEventListener("focus", load); };
  }, []);
  if (!overview) return null;
  document.documentElement.lang = overview.language;
  const t = words(overview.language);
  const usb = overview.usb.filter((device) => device.linked && !overview.usbOff.includes(device.serial)).map((device) => ({ id: device.serial, name: device.name, way: "cable" as const }));
  const wifi = overview.paired.filter((device) => device.here).map((device) => ({ id: device.id, name: device.name, way: "air" as const }));
  const all = [...usb, ...wifi];
  return (
    <Card of={deck} title={all.length > 0 ? t("card.some", { count: all.length }) : t("card.none")} text={all.length > 0 ? "" : t("card.noneHint")} onFit={api.fitCard} onClose={api.closeCard}>
      {overview.portTaken && <Hint>{t("portTaken", { port: overview.port })}</Hint>}
      {all.length > 0 && (
        <ul className="ui-rows">
          {all.map((device) => {
            const Way = device.way === "cable" ? Usb : Wifi;
            return <li key={device.id}><Way size={20} aria-hidden="true" /><span>{device.name}<small>{t(`card.${device.way}`)}</small></span></li>;
          })}
        </ul>
      )}
    </Card>
  );
}
