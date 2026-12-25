import type { ComponentProps } from "react";
import { Icon } from "../icons";
import styles from "./action-button.module.css";

type ButtonProps = Omit<ComponentProps<"button">, "type" | "aria-pressed">;

type IconButtonProps = Omit<ButtonProps, "aria-label" | "children"> & {
  icon: ComponentProps<typeof Icon>["name"];
  size?: number;
  label: string;
  pressed?: boolean;
};

/** A stable label and pressed state are appropriate for toggles such as Loop.
 * For actions such as Play/Pause, update the label and omit pressed. */
export function IconButton({ label, icon, size, pressed, ...props }: IconButtonProps) {
  return (
    <button type="button" title={label} {...props} aria-label={label} aria-pressed={pressed}>
      <Icon name={icon} size={size} />
    </button>
  );
}

type ToggleButtonProps = Omit<ButtonProps, "onClick"> & {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
};

export function ToggleButton({ pressed, onPressedChange, ...props }: ToggleButtonProps) {
  return <button {...props} type="button" aria-pressed={pressed} onClick={() => onPressedChange(!pressed)} />;
}

type ActionButtonProps = ComponentProps<"button"> & {
  tone?: "primary" | "secondary";
};

/** Text actions use the Blend treatment. Icon-only and toggle controls stay independent. */
export function ActionButton({ tone = "secondary", type = "button", className, ...props }: ActionButtonProps) {
  return (
    <button
      {...props}
      type={type}
      data-tone={tone}
      className={[styles.action, className].filter(Boolean).join(" ")}
    />
  );
}
