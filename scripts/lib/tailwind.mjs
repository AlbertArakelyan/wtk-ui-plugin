// How to connect Tailwind CSS 4 to each build tool. Follows the guides at
// https://tailwindcss.com/docs/installation/framework-guides and the docs of the build tools.

const POSTCSS_CONFIG = "export default { plugins: { '@tailwindcss/postcss': {} } }"
const CONNECTED = /@tailwindcss\/(vite|postcss|turbopack|webpack)|@rsbuild\/plugin-tailwindcss/g

const viteSteps = (where) => ({
  packages: ['@tailwindcss/vite'],
  todo: [`Add Tailwind to ${where}: import tailwindcss from '@tailwindcss/vite', and put tailwindcss() in plugins.${/^the Vite config$/.test(where) ? ' If there is no vite.config file, create one.' : ''}`]
})
const postcssSteps = {
  packages: ['@tailwindcss/postcss', 'postcss'],
  todo: [`Add Tailwind to postcss.config.mjs: ${POSTCSS_CONFIG}. If the project has a PostCSS config already, add the plugin there.`]
}

/** Returns the packages, the steps that are left, and whether the app can import main.css itself. */
export function connectTailwind(project, { mainCss, hasStylesheet }) {
  const { framework, frameworkVersion, buildConfigs, deps, pkg, typescript } = project
  const connected = buildConfigs.match(CONNECTED)
  const buildTodo = []
  // The kit's files don't import React, so JSX has to be compiled the way React 17 and later do it.
  if (framework === 'Gatsby' && !/jsxRuntime/.test(buildConfigs)) {
    buildTodo.push("Set jsxRuntime: 'automatic' in the Gatsby config. Without it, the kit's components fail with \"React is not defined\".")
  }
  if (framework === 'webpack' || framework === 'Rspack') {
    buildTodo.push(`Check that ${framework} compiles .ts and .tsx files with the automatic JSX runtime, and that resolve.extensions has both.`)
  }
  const usesCli = deps['@tailwindcss/cli'] || deps['@tailwindcss/browser']

  if (connected) return { packages: [...new Set(connected)], todo: buildTodo, importsCss: true }
  if (hasStylesheet && (usesCli || deps.tailwindcss)) {
    return {
      packages: [],
      todo: usesCli ? buildTodo : [...buildTodo, 'Check that the build runs Tailwind. The stylesheet loads it, but no build config in this folder mentions it.'],
      importsCss: true
    }
  }

  const steps = (() => {
    switch (framework) {
      case 'Next.js': {
        const [major, minor] = frameworkVersion ?? [0, 0]
        const usesTurbopack =
          (major > 16 || (major === 16 && minor >= 5)) &&
          !/--webpack|--rspack/.test(Object.values(pkg.scripts ?? {}).join('\n')) &&
          !deps['next-rspack']
        if (!usesTurbopack) return postcssSteps
        return {
          packages: ['@tailwindcss/turbopack'],
          todo: ["Add Tailwind to the Next.js config: turbopack: { rules: { '*.css': { loaders: ['@tailwindcss/turbopack'] } } }. Keep the rules that are there."]
        }
      }
      case 'Vite':
      case 'React Router':
        return viteSteps('the Vite config')
      case 'Remix':
        return deps.vite ? viteSteps('the Vite config') : postcssSteps
      case 'TanStack Start':
        return deps['@rsbuild/core'] ? postcssSteps : viteSteps('the Vite config')
      case 'electron-vite':
        return viteSteps('the renderer part of electron.vite.config')
      case 'Astro':
        return viteSteps('the Astro config, under vite: { plugins: [] }')
      case 'Rsbuild':
        return {
          packages: ['@rsbuild/plugin-tailwindcss'],
          todo: ["Add Tailwind to the Rsbuild config: import { pluginTailwindcss } from '@rsbuild/plugin-tailwindcss', and put pluginTailwindcss() in plugins."]
        }
      case 'Rspack':
        return {
          packages: [...postcssSteps.packages, 'postcss-loader'],
          todo: [
            ...postcssSteps.todo,
            "Make Rspack run PostCSS on CSS files. If the config has a rule for .css, add 'postcss-loader' as its last loader. If not, add { test: /\\.css$/, use: ['postcss-loader'], type: 'css' }."
          ]
        }
      case 'webpack':
        return {
          packages: ['@tailwindcss/webpack', ...(deps['css-loader'] ? [] : ['css-loader', 'style-loader'])],
          todo: ["Add Tailwind to the webpack config: the rule for .css files needs '@tailwindcss/webpack' as its last loader. If there is no such rule, add { test: /\\.css$/i, use: ['style-loader', 'css-loader', '@tailwindcss/webpack'] }."]
        }
      case 'Parcel':
        return {
          packages: ['@tailwindcss/postcss', 'postcss'],
          todo: ['Create .postcssrc: { "plugins": { "@tailwindcss/postcss": {} } }. If the project has a PostCSS config already, add the plugin there.']
        }
      case 'Gatsby':
        return {
          packages: ['@tailwindcss/postcss', 'postcss', 'gatsby-plugin-postcss'],
          todo: ["Add 'gatsby-plugin-postcss' to plugins in the Gatsby config.", ...postcssSteps.todo]
        }
      default: {
        // Create React App can't load Tailwind 4, and unknown build tools may not either. Tailwind's
        // own command line tool works with all of them.
        const isCra = framework === 'Create React App'
        const output = isCra ? 'public/wtk.css' : mainCss.replace(/main\.css$/, 'main.build.css')
        return {
          packages: ['@tailwindcss/cli'],
          importsCss: false,
          todo: [
            `Build the stylesheet with Tailwind's command line tool: tailwindcss -i ${mainCss} -o ${output} --minify. Add it as a "css" script in package.json, run it before the start and build scripts, and add ${output} to .gitignore.`,
            isCra
              ? 'Load it in the <head> of public/index.html: <link rel="stylesheet" href="%PUBLIC_URL%/wtk.css" />'
              : `Import ${output} in the file where the app starts.`
          ]
        }
      }
    }
  })()

  const todo = [...steps.todo, ...buildTodo]
  const packages = [...steps.packages]
  if (framework === 'Create React App' && !project.has('tsconfig.json')) {
    // Its type check runs in every build. It needs React's types, and does not accept TypeScript 5.
    if (!typescript) packages.push('typescript@4')
    packages.push('@types/react', '@types/react-dom')
    todo.push('Create tsconfig.json: { "compilerOptions": { "jsx": "react-jsx", "skipLibCheck": true }, "include": ["src"] }. Without it, Create React App does not find .tsx files. It adds its other settings on the first run.')
  }
  return { packages, todo, importsCss: steps.importsCss ?? true }
}
