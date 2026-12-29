/** The same keys as the English texts, with any words. */
export type Translated<T> = { readonly [K in keyof T]: string }
