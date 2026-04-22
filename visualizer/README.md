# Device Farm Visualizer

React viewer for Rooter Device Farm artifacts under `../devicefarm-results`.

## Run

```sh
cd /home/ec2-user/simple-android-hello-world/visualizer
npm install
npm run dev
```

Open the Vite URL, usually:

```text
http://localhost:5173
```

The API runs on port `4200`.

## Production Build

```sh
cd /home/ec2-user/simple-android-hello-world/visualizer
npm run build
npm start
```

Open:

```text
http://localhost:4200
```

## Different Results Directory

```sh
RESULTS_ROOT=/path/to/devicefarm-results npm run dev
```
