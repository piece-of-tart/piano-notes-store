import { readFileSync } from 'node:fs'
import { load } from 'js-yaml'
import Ajv from 'ajv/dist/2020.js'

const { components } = load(readFileSync('../contracts/openapi.yaml', 'utf8'))
const examples = JSON.parse(readFileSync('../contracts/examples.json'))
const validator = new Ajv({ strict: false, validateFormats: false })
function validate(name, example) {
  const check = validator.compile({ components, $ref: '#/components/schemas/' + name })
  if (!check(example)) throw new Error(name + ' ' + validator.errorsText(check.errors))
}
for (const [schema, value] of Object.entries(examples)) validate(schema, value)
validate('Catalog', { items: [examples.Score], total: 1 })
for (const file of ['full', 'preview'])
  validate('Track', JSON.parse(readFileSync('../tests/fixtures/' + file + '.json')))
for (const entry of JSON.parse(readFileSync('../seed/editorial.json', 'utf8')))
  validate('EditorialEntry', { archived: false, revision: 1, ...entry })
console.log('OpenAPI examples match schemas')
