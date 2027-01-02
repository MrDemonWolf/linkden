import { createContext } from "react";

/**
 * How often the form around a field was discarded. A field that is still working, such as an
 * upload, stops when it goes up: nothing started before a Discard changes the form after it.
 */
export const DiscardCount = createContext(0);

/** Tells the form that a field under it is cropping or uploading a picture, which a save would miss. */
export const ReportBusyImage = createContext<(isBusy: boolean) => void>(() => {});
