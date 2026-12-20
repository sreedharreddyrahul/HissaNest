import { appName } from "../shared/brand.ts";

export function Logo() {
  return <img src="/hissanest.png" width="186" height="62" alt={appName} />;
}

export function NestLoader() {
  return (
    <div className="nest-loader" role="status">
      <div className="nest-motion">
        <img src="/icon.svg" alt="" width="68" height="68" />
      </div>
      Opening your Nest…
    </div>
  );
}
