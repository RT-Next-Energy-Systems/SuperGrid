"use client";
// RTnexen UI Kit：零外部相依的 React 介面元件庫（ui-kit/README.md）。
// 內部按功能模組拆分於 ./components/，本檔維持單一匯出入口，100% 向下相容。
import "./ui.css";

export { useDevice, detectUiDevice, startUiDevice, setUiDisplayMode, useDisplayMode, setUiTheme, useTheme, startUiTheme, usePwaInstall, useOnline, isCommitEnter, useOutsidePress } from "./components/platform";
export type { UiDevice, UiTabletLayout, UiDisplayMode, UiFold, UiTheme } from "./components/platform";
export { UIProvider, useUI, useShell } from "./components/context";
export type { UILabels, UIIcons, UINavigateHandler, UIContextValue, UIProviderProps, Icon, Option, MobileHeaderMode, ShellContextValue } from "./components/context";
export { Button, Spinner, ToggleButton, Tooltip, Accordion, Card, SettingsRow, SettingsCard, DayCell, Badge, Tag, Steps, Avatar, AvatarGroup, BackButton, SplitPane, Actions, Collapsible, EmptyState, Skeleton, StatusDot, Banner, LoadError, Forbidden, ProgressBar, geo, Landmark, BulkActionBar, Dropzone } from "./components/primitives";
export type { ButtonProps, SpinnerProps, ToggleButtonProps, TooltipProps, AccordionItem, AccordionProps, CardProps, SettingsControl, SettingsRowProps, SettingsCardProps, DayCellProps, BadgeProps, TagProps, StepItem, StepsProps, AvatarProps, AvatarGroupProps, BackButtonProps, SplitPaneProps, ActionsProps, CollapsibleProps, EmptyStateProps, SkeletonProps, StatusDotProps, BannerProps, LoadErrorProps, ForbiddenProps, ProgressBarProps, GeoValues, LandmarkProps, BulkActionBarLabels, BulkActionBarProps, DropzoneProps } from "./components/primitives";
export { Input, Textarea, Select, SearchInput, Field, Checkbox, Switch, RadioGroup, Slider, NumberInput, Rating, RangeSlider, InlineRename } from "./components/inputs";
export type { InputProps, TextareaProps, SelectProps, SearchInputProps, FieldProps, CheckboxProps, SwitchProps, RadioOption, RadioGroupProps, SliderProps, NumberInputProps, RatingProps, RangeSliderProps, InlineRenameProps } from "./components/inputs";
export { Tree, useScrollStrip, ScrollStrip, Tabs, Segmented, SideNav, BottomNav, ToolTiles, ToolTile, ToolTileButton, PageBar, Pager } from "./components/navigation";
export type { TreeDropPosition, TreeNode, TreeProps, TabsProps, ScrollStripProps, SegmentedProps, SideNavItem, SideNavGroup, SideNavProps, BottomNavProps, ToolTilesProps, ToolTileProps, ToolTileButtonProps, PageBarProps, PagerLabels, PagerProps } from "./components/navigation";
export { copyText, ExpandPanel, MenuItem, MenuSeparator, Popover, Dialog, ConfirmDialog, useDrawerHeaderSlot, Drawer, BottomSheet, CommandPalette, dismissToast, toast, Toaster, Toast, MenuSearch } from "./components/overlays";
export type { MenuItemProps, MenuSeparatorProps, PopoverProps, DialogProps, ConfirmDialogProps, DrawerDiscardConfirm, DrawerProps, BottomSheetProps, CommandItem, CommandPaletteProps, ToastOptions, ToasterProps, ToastProps, MenuSearchProps } from "./components/overlays";
export { ListSelect, MenuButton, PickerMenu, Combobox, MultiSelect, DatePicker, DateRangePicker } from "./components/pickers";
export type { ListSelectProps, MenuButtonItem, MenuButtonProps, PickerMenuProps, ComboboxProps, MultiSelectProps, DatePickerProps, DateRangeValue, DateRangePickerProps } from "./components/pickers";
export { DataTable } from "./components/data";
export { OrgChart } from "./components/orgchart";
export type { DataTableColumn, DataTableProps } from "./components/data";
export type { OrgChartNode, OrgChartProps } from "./components/orgchart";
export { PageErrorBoundary, SidebarSection, AppShell, ShellPanel } from "./components/shell";
export type { PageErrorBoundaryProps, ShellTool, ShellAccount, AppShellProps, SidebarSectionProps, ShellPanelProps } from "./components/shell";
