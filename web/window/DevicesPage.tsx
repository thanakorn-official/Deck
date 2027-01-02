/** The phones and tablets that show the panel, over USB and over Wi-Fi. */
import { Actions, Ask, Badge, Box, Button, Empty, Hint, IconButton, Item, Moai, Note, Page, Problem, QrCode, Section, Switch, type Toast } from "@noah/ui";
import { Download, ExternalLink, Globe, Monitor, QrCode as QrIcon, Unlink, X } from "@noah/ui/signs";
import { deck } from "@noah/ui/statues/deck";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type Invitation, type Overview, type UsbDevice } from "./api";
import type { T } from "./i18n";

type Run = (work: Promise<unknown>) => Promise<boolean>;
const PLATFORM_TOOLS = "https://developer.android.com/tools/releases/platform-tools";

/** How a device that is plugged in stands, and whether that asks for something. */
function standing(device: UsbDevice, on: boolean, t: T): ReactNode {
  if (!on) return t("off");
  if (device.standing === "unauthorized") return <Badge tone="warn" dot>{t("unauthorized")}</Badge>;
  if (device.standing === "offline") return <Badge tone="warn" dot>{t("away")}</Badge>;
  return device.linked ? <Badge tone="good" dot>{t("linked")}</Badge> : t("linking");
}

/** Deck's own app needs no internet and no browser; the browser is for devices that refuse the app. */
function OnDevice({ device, t, run }: { device: UsbDevice; t: T; run: Run }) {
  const [busy, setBusy] = useState(false);
  const open = (browser: boolean) => { setBusy(true); void run(api.openOnDevice(device.serial, browser)).then(() => setBusy(false)); };
  const word = device.app === "missing" ? "installApp" : device.app === "old" ? "updateApp" : "openPage";
  return (
    <div className="on-device">
      {word === "installApp" && <Hint>{t("installHint")}</Hint>}
      <Actions>
        <Button kind={word === "openPage" ? "plain" : "primary"} icon={ExternalLink} disabled={busy} onClick={() => open(false)}>{t(busy ? "opening" : word)}</Button>
        <Button kind="quiet" icon={Globe} disabled={busy} onClick={() => open(true)}>{t("openBrowser")}</Button>
      </Actions>
    </div>
  );
}

function Cable({ overview, first, t, run }: { overview: Overview; first: boolean; t: T; run: Run }) {
  if (!overview.adb) return <Note tone="warn" title={t("adbNone")} text={t("adbHow")}><Button icon={Download} onClick={() => void run(api.tryAction({ type: "url", url: PLATFORM_TOOLS }))}>{t("adbGet")}</Button></Note>;
  return (
    <>
      {overview.usb.length > 0 && (
        <Box label={t("usb")}>
          {overview.usb.map((device) => {
            const on = !overview.usbOff.includes(device.serial);
            return (
              <Item key={device.serial} picture={<Moai of={deck} size={40} state={on && device.linked ? "whole" : "ghost"} />} title={device.name} text={standing(device, on, t)}
                end={<Switch bare label={t("useAs", { name: device.name })} on={on} onChange={(value) => void run(api.setUsb(device.serial, value))} />}>
                {on && device.linked && <OnDevice device={device} t={t} run={run} />}
              </Item>
            );
          })}
        </Box>
      )}
      {overview.usb.length === 0 && <div className="ways-none"><Empty title={t("usbNone")} text={t("usbNoneHint")} /></div>}
      <details className="how" open={first && overview.usb.length === 0}>
        <summary>{t("usbHow")}</summary>
        <ol>{(["usbStep1", "usbStep2", "usbStep3"] as const).map((step) => <li key={step}>{t(step)}</li>)}</ol>
      </details>
    </>
  );
}

/** How long something still holds, in seconds. */
function useLeft(until: number | null): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (until === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [until]);
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
}

function Air({ overview, first, t, run, say }: { overview: Overview; first: boolean; t: T; run: Run; say: (toast: Omit<Toast, "id">) => void }) {
  // null: this PC has no address to put into a code.
  const [invitation, setInvitation] = useState<(Invitation & { until: number }) | null | undefined>(undefined);
  const [over, setOver] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const left = useLeft(invitation?.until ?? null);
  const { pairing, paired } = overview;
  const before = useRef({ pairing, paired });
  // Used by a device, or too old.
  useEffect(() => {
    const { pairing: was, paired: known } = before.current;
    before.current = { pairing, paired };
    if (!was || pairing) return;
    const came = paired.find((device) => known.every((other) => other.id !== device.id));
    setInvitation(undefined);
    if (came) say({ text: t("joined", { name: came.name }) }); else setOver(true);
  }, [pairing, paired, say, t]);
  const invite = async () => {
    setOver(false);
    if (!overview.wifi && !(await run(api.setWifi(true)))) return;
    await run(api.invite().then((got) => setInvitation(got && { ...got, until: Date.now() + got.seconds * 1000 })));
  };
  const stop = () => { setInvitation(undefined); before.current = { ...before.current, pairing: false }; void run(api.stopInviting()); };
  return (
    <>
      <Box plain>
        <Switch label={t("wifiOn")} hint={t("wifiHint")} on={overview.wifi} onChange={(on) => { setInvitation(undefined); void run(api.setWifi(on)); }} />
        {overview.wifi && paired.map((device) => (
          <Item plain key={device.id} picture={<Moai of={deck} size={40} state={device.here ? "whole" : "ghost"} />} title={device.name}
            text={device.here ? <Badge tone="good" dot>{t("linked")}</Badge> : t("notHere")}
            end={<IconButton kind="quiet" name={t("forget", { name: device.name })} icon={Unlink} aria-expanded={sure === device.id} onClick={() => setSure(sure === device.id ? null : device.id)} />}>
            {sure === device.id && <Ask danger text={t("forgetSure", { name: device.name })} close={{ name: t("close"), run: () => setSure(null) }}><Button kind="danger" icon={Unlink} onClick={() => { setSure(null); void run(api.forget(device.id)); }}>{t("forgetDo")}</Button></Ask>}
          </Item>
        ))}
      </Box>
      {invitation === null && <Problem close={{ name: t("close"), run: () => setInvitation(undefined) }}>{t("noNetwork")}</Problem>}
      {over && !invitation && <Hint role="status">{t("tooOld")}</Hint>}
      {invitation ? (
        <figure className="invite">
          <QrCode size={invitation.size} dots={invitation.dots} label={t("invite")} />
          <figcaption>
            <ol><li>{t("scan1")}</li><li>{t("scan2")}</li><li>{t("scan3")}</li></ol>
            <p>{t("scanLeft", { time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` })}</p>
          </figcaption>
          <IconButton kind="quiet" name={t("cancel")} icon={X} onClick={stop} />
          <Hint>{t("scanApple")}</Hint>
        </figure>
      ) : <Actions><Button kind={first ? "primary" : "plain"} icon={QrIcon} onClick={() => void invite()}>{t("invite")}</Button></Actions>}
    </>
  );
}

/** Cast connects PCs and keeps what each may do. Here one only sees what came of it. */
function Computers({ of: { cast, pcs }, t, run }: { of: Overview["pcs"]; t: T; run: Run }) {
  if (cast === "missing") return <Hint>{t("castMissing")}</Hint>;
  const open = <Actions><Button icon={ExternalLink} onClick={() => void run(api.tryAction({ type: "program", id: "cast" }))}>{t("castOpen")}</Button></Actions>;
  if (cast !== "on") return <><Hint>{t(cast === "closed" ? "castClosed" : "castOff")}</Hint>{open}</>;
  if (pcs.length === 0) return <><div className="ways-none"><Empty title={t("pcsNone")} text={t("pcsNoneHint")} /></div>{open}</>;
  return (
    <>
      <Box label={t("pcs")}>
        {pcs.map((pc) => <Item key={pc.id} picture={<Monitor size={28} aria-hidden="true" />} title={pc.name} text={pc.open ? <Badge tone="good" dot>{t("pcOpen")}</Badge> : t("pcShut")} />)}
      </Box>
      <Hint>{t(pcs.some((pc) => pc.open) ? "pcsHow" : "pcShutHint")}</Hint>
    </>
  );
}

export function DevicesPage({ overview, first, wrong, t, run, say, close }: {
  /** Nothing has ever shown the panel. */
  overview: Overview; first: boolean; wrong: ReactNode; t: T; run: Run; say: (toast: Omit<Toast, "id">) => void; close: () => void;
}) {
  return (
    <Page title={t(first ? "devicesFirst" : "devices")} lead={t("devicesLead")} close={{ name: t(first ? "later" : "closeDevices"), run: close }}>
      {wrong}
      {overview.portTaken && <Problem>{t("portTaken", { port: overview.port })}</Problem>}
      <div className="ways">
        <Section title={t("usb")} hint={t("usbFor")}><Cable overview={overview} first={first} t={t} run={run} /></Section>
        <Section title={t("wifi")} hint={t("wifiFor")}><Air overview={overview} first={first} t={t} run={run} say={say} /></Section>
        {!first && <Section title={t("pcs")} hint={t("pcsFor")}><Computers of={overview.pcs} t={t} run={run} /></Section>}
      </div>
    </Page>
  );
}
