import { useCountUp } from "./motion";
import { inr } from "./api";

// Shows `value` through `format`, counting up to it. Drop it in where a plain number was.
function CountUp({ value, format = inr, duration }) {
  const shown = useCountUp(Number(value) || 0, duration);
  return <>{format(shown)}</>;
}

export default CountUp;
