import type { MantineSize } from "@mantine/core";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { HintedButton } from "./hinted-button";
import "./control-icon-button.css";

type NativeButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "color" | "style"
>;

/**
 * @component ControlIconButton
 * @description 控制面纯图标按钮：统一命中区与 hover 底，对齐模型渠道操作行。
 */
export function ControlIconButton({
  danger = false,
  plain = false,
  className,
  size = "md",
  children,
  ...props
}: NativeButtonProps & {
  disabledReason?: string;
  children?: ReactNode;
  size?: MantineSize;
  danger?: boolean;
  plain?: boolean;
}) {
  const classes = [
    plain ? "icon-plain" : "icon-button",
    "control-icon-button",
    danger ? "danger" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <HintedButton className={classes} size={size} {...props}>
      {children}
    </HintedButton>
  );
}
