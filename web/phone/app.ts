/** As the device has it, or one of both. */
export type Theme = "auto" | "light" | "dark";

/** What Deck's own app for Android offers: android/java/app/noah/deck/Main.java. An older one may lack some of it. */
interface App {
  awake?(on: boolean): void; theme?(theme: Theme): void; lost?(): void; ready?(): void;
  /** Rings once as an alarm clock does, however low the music is. */
  ring?(): void;
  /** Whether not even an alarm clock is heard on this device. */
  silent?(): boolean;
}
export const app = (window as unknown as { DeckApp?: App }).DeckApp;
