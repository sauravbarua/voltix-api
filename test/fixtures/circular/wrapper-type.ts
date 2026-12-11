// Keeps SWC's decorator metadata from touching a class that is still loading in an import cycle.
export type WrapperType<T> = T;
