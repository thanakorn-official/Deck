/** The phones and tablets that show the panel, over USB and over Wi-Fi. */
import { Actions, Button, Hint, IconButton, Moai, Problem, QrCode, Switch } from "@noah/ui";
import { ExternalLink, Globe, QrCode as QrIcon, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Invitation, type Overview, type UsbDevice } from "./api";
import type { T } from "./i18n";

type Run = (work: Promise<unknown>) => Promise<boolean>;

function standing(device: UsbDevice, on: boolean, t: T): string {
  if (!on) return t("off");
  if (device.standing === "unauthorized") return t("unauthorized");
  if (device.standing === "offline") return t("away");
  return t(device.linked ? "linked" : "linking");
}

/** Deck's own app needs no internet and no browser; the browser is for devices that refuse the app. */
function OnDevice({ device, t, run }: { device: UsbDevice; t: T; run: Run }) {
  const [busy, setBusy] = useState(false);
  const open = (browser: boolean) => { setBusy(true); void run(api.openOnDevice(device.serial, browser)).then(() => setBusy(false)); };
  const word = device.app === "missing" ? "installApp" : device.app === "old" ? "updateApp" : "openPage";
  return (
    <>
      {word === "installApp" && <Hint>{t("installHint")}</Hint>}
      <Actions>
        <Button kind={word === "openPage" ? "plain" : "primary"} icon={ExternalLink} disabled={busy} onClick={() => open(false)}>{t(busy ? "opening" : word)}</Button>
        <Button kind="quiet" icon={Globe} disabled={busy} onClick={() => open(true)}>{t("openBrowser")}</Button>
      </Actions>
    </>
  );
}

function Wifi({ overview, t, run }: { overview: Overview; t: T; run: Run }) {
  // null: this PC has no address to put into a code.
  const [invitation, setInvitation] = useState<Invitation | null | undefined>(undefined);
  const { pairing } = overview;
  // Used by a device, or too old.
  const [wasPairing, setWasPairing] = useState(false);
  useEffect(() => {
    if (wasPairing && !pairing) setInvitation(undefined);
    setWasPairing(pairing);
  }, [pairing, wasPairing]);
  const invite = () => run(api.invite().then(setInvitation));
  return (
    <section>
      <Switch label={t("wifi")} hint={t("wifiHint")} on={overview.wifi} onChange={(on) => { setInvitation(undefined); void run(api.setWifi(on)); }} />
      {overview.wifi && <>
        {overview.paired.length > 0 && (
          <ul className="devices">
            {overview.paired.map((device) => (
              <li key={device.id}>
                <Moai of="deck" size={34} state={device.here ? "whole" : "ghost"} />
                <span>{device.name}<small>{t(device.here ? "here" : "notHere")}</small></span>
                <IconButton name={t("forget", { name: device.name })} icon={X} onClick={() => void run(api.forget(device.id))} />
              </li>
            ))}
          </ul>
        )}
        {invitation === null && <Problem close={{ name: t("close"), run: () => setInvitation(undefined) }}>{t("noNetwork")}</Problem>}
        {invitation ? (
          <figure>
            <IconButton name={t("cancel")} icon={X} onClick={() => { setInvitation(undefined); void run(api.stopInviting()); }} />
            <QrCode size={invitation.size} dots={invitation.dots} label={t("invite")} />
            <figcaption><Hint>{t("scan", { minutes: Math.round(invitation.seconds / 60) })}</Hint><Hint>{t("scanApple")}</Hint></figcaption>
          </figure>
        ) : <Actions><Button icon={QrIcon} onClick={() => void invite()}>{t("invite")}</Button></Actions>}
      </>}
    </section>
  );
}

export function Devices({ overview, t, run }: { overview: Overview; t: T; run: Run }) {
  return (
    <>
      <h2>{t("devices")}</h2>
      {overview.portTaken && <Problem>{t("portTaken", { port: overview.port })}</Problem>}
      <section>
        <h3>{t("usb")}</h3>
        {!overview.adb ? <Hint>{t("adbNone")}</Hint> : overview.usb.length === 0 ? <><Hint>{t("usbNone")}</Hint><Hint>{t("usbHow")}</Hint></> : overview.usb.map((device) => {
          const on = !overview.usbOff.includes(device.serial);
          return (
            <div key={device.serial} className="usb">
              <Switch label={device.name} hint={standing(device, on, t)} on={on} onChange={(value) => void run(api.setUsb(device.serial, value))} />
              {on && device.linked && <OnDevice device={device} t={t} run={run} />}
            </div>
          );
        })}
      </section>
      <Wifi overview={overview} t={t} run={run} />
    </>
  );
}
