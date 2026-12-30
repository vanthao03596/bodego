import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";

import { FormColorField } from "../../src/components/color-field";
import { ErrorText } from "../../src/components/form-fields";
import {
  fontPairs,
  fontTokens,
  luminance,
  tooClose,
} from "../../src/features/website/look";
import type { FontPair } from "../../src/features/website/look";
import { fontPairLabels, palettes } from "../../src/features/website/model";
import type { Look } from "../page";
import { PictureField } from "./fields";

const OWN = "own";
const tile =
  "flex cursor-pointer items-center gap-3 rounded-md border border-border-strong bg-surface p-2.5 text-sm font-medium has-data-checked:border-primary has-data-checked:bg-primary-subtle";
const heading = "text-sm font-semibold";

export function LookSettings({
  look,
  onChange,
}: {
  look: Look;
  onChange: (look: Look, what?: string) => void;
}) {
  const ready = palettes.findIndex(
    ({ brandColor, groundColor }) =>
      brandColor === look.brandColor && groundColor === look.groundColor,
  );
  const [mixing, setMixing] = useState(false);
  const chosen = mixing || ready < 0 ? OWN : String(ready);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 p-4">
      <PictureField
        label="Logo"
        hint="Nền trong suốt là đẹp nhất. Chưa có thì hiện tên shop."
        value={look.logo}
        onChange={(logo) => onChange({ ...look, logo })}
        className="aspect-2/1"
        fit="object-contain p-2"
      />
      <section className="grid gap-2.5">
        <h3 className={heading}>Màu</h3>
        <RadioGroup
          aria-label="Màu"
          value={chosen}
          onValueChange={(next) => {
            setMixing(next === OWN);
            const palette = palettes[Number(next)];
            if (next === OWN || !palette) return;
            const { brandColor, groundColor } = palette;
            onChange({ ...look, brandColor, groundColor });
          }}
          className="grid grid-cols-2 gap-2"
        >
          {[
            ...palettes.map((palette, index) => ({
              ...palette,
              value: String(index),
            })),
            { ...look, name: "Màu riêng", value: OWN },
          ].map(({ name, value, brandColor, groundColor }) => (
            <label key={value} htmlFor={`colors-${value}`} className={tile}>
              <Radio id={`colors-${value}`} value={value} className="sr-only">
                <RadioIndicator />
              </Radio>
              <span
                aria-hidden="true"
                className="flex h-7 w-10 shrink-0 items-center justify-end rounded-sm border border-border-strong p-1"
                style={{ background: groundColor }}
              >
                <span
                  className="h-full w-1/2 rounded-xs"
                  style={{ background: brandColor }}
                />
              </span>
              <span className="min-w-0 truncate">{name}</span>
            </label>
          ))}
        </RadioGroup>
        {chosen === OWN && <OwnColors look={look} onChange={onChange} />}
      </section>
      <section className="grid gap-2.5">
        <h3 className={heading}>Font</h3>
        <RadioGroup<FontPair>
          aria-label="Font"
          value={look.fonts}
          onValueChange={(fonts) => fonts && onChange({ ...look, fonts })}
          className="grid gap-2"
        >
          {fontPairs.map((pair) => {
            const tokens = fontTokens(pair);
            return (
              <label
                key={pair}
                htmlFor={`fonts-${pair}`}
                className={`${tile} justify-between`}
              >
                <Radio id={`fonts-${pair}`} value={pair} className="sr-only">
                  <RadioIndicator />
                </Radio>
                {fontPairLabels[pair]}
                <span
                  className="truncate text-lg leading-tight"
                  style={{
                    fontFamily: tokens["--font-heading"],
                    fontWeight: tokens["--heading-weight"],
                  }}
                >
                  Linen mùa hè
                </span>
              </label>
            );
          })}
        </RadioGroup>
      </section>
    </div>
  );
}

function OwnColors({
  look,
  onChange,
}: {
  look: Look;
  onChange: (look: Look, what?: string) => void;
}) {
  const { brandColor, groundColor } = look;
  const { control, watch, reset } = useForm({
    defaultValues: { brandColor, groundColor },
  });
  // Undoing changes them from outside of the form.
  useEffect(
    () => reset({ brandColor, groundColor }),
    [reset, brandColor, groundColor],
  );
  useEffect(() => {
    const { unsubscribe } = watch((next, { name }) => {
      if (name) onChange({ ...look, ...(next as typeof look) }, name);
    });
    return unsubscribe;
  });
  return (
    <div className="grid gap-4 pt-2">
      <FormColorField control={control} name="brandColor" label="Màu chính" />
      {tooClose(look) && (
        <ErrorText>Màu chính quá gần màu nền, nút sẽ chìm mất.</ErrorText>
      )}
      <FormColorField control={control} name="groundColor" label="Màu nền" />
      {luminance(groundColor) < 0.7 && (
        <ErrorText>Nền phải là màu sáng, để chữ luôn dễ đọc.</ErrorText>
      )}
    </div>
  );
}
