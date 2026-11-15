import { defineBackground } from "wxt/utils/define-background";
import { bootstrapBackground } from "../src/background/index";

export default defineBackground(() => {
  bootstrapBackground();
});
