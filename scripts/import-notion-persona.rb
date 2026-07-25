#!/usr/bin/env ruby

require 'csv'
require 'json'
require 'net/http'
require 'time'
require 'uri'

export_root, project_id, owner_uid = ARGV
access_token = ENV['FIREBASE_ACCESS_TOKEN']
dry_run = ENV['DRY_RUN'] == '1'

abort 'Usage: import-notion-persona.rb EXPORT_ROOT PROJECT_ID OWNER_UID' unless export_root && project_id && owner_uid
abort 'FIREBASE_ACCESS_TOKEN is required' if access_token.to_s.empty? && !dry_run

def normalized(text)
  text.to_s
      .encode('UTF-8', invalid: :replace, undef: :replace)
      .tr("\u00A0", ' ')
      .gsub(/\r\n?/, "\n")
      .gsub(/[ \t]+/, ' ')
      .strip
end

def parse_page(path)
  text = File.read(path, encoding: 'bom|utf-8').gsub(/\r\n?/, "\n")
  blocks = text.split(/\n{2,}/)
  title_block = blocks.shift.to_s.sub(/\A#\s*/, '').strip

  properties = {}
  if blocks.first
    property_lines = blocks.first.lines.map(&:strip)
    if property_lines.any? { |line| line.start_with?('Type:') }
      property_lines.each do |line|
        key, value = line.split(':', 2)
        properties[key] = value.to_s.strip if value
      end
      blocks.shift
    end
  end

  {
    id: File.basename(path, '.md')[/([0-9a-f]{32})\z/i, 1] || "notion-#{path.hash.abs}",
    title_block: title_block,
    body: blocks.join("\n\n").strip,
    properties: properties
  }
end

def firestore_value(value)
  case value
  when Hash
    { 'mapValue' => { 'fields' => value.transform_values { |item| firestore_value(item) } } }
  when Array
    { 'arrayValue' => { 'values' => value.map { |item| firestore_value(item) } } }
  when TrueClass, FalseClass
    { 'booleanValue' => value }
  when Integer
    { 'integerValue' => value.to_s }
  when Float
    { 'doubleValue' => value }
  when NilClass
    { 'nullValue' => nil }
  else
    { 'stringValue' => value.to_s }
  end
end

def request_json(method, url, token, body = nil)
  uri = URI(url)
  request = case method
            when :get then Net::HTTP::Get.new(uri)
            when :patch then Net::HTTP::Patch.new(uri)
            else raise "Unsupported method: #{method}"
            end
  request['Authorization'] = "Bearer #{token}"
  request['Content-Type'] = 'application/json'
  request.body = JSON.generate(body) if body

  response = Net::HTTP.start(uri.hostname, uri.port, use_ssl: true) do |http|
    http.request(request)
  end
  [response.code.to_i, response.body]
end

csv_path = Dir.glob(File.join(export_root, '**', '*_all.csv')).first
abort 'Could not find the Notion _all.csv database export' unless csv_path

pages_by_title = Hash.new { |hash, key| hash[key] = [] }
Dir.glob(File.join(export_root, '**', '*.md')).sort.each do |path|
  page = parse_page(path)
  pages_by_title[normalized(page[:title_block])] << page
end

rows = CSV.read(csv_path, headers: true, encoding: 'bom|utf-8')
grouped = Hash.new { |hash, key| hash[key] = [] }
matched_pages = 0

rows.each_with_index do |row, index|
  raw_name = row['Name'].to_s.strip
  raw_name = 'Untitled' if raw_name.empty?

  page = pages_by_title[normalized(raw_name)].shift
  matched_pages += 1 if page
  name_lines = raw_name.gsub(/\r\n?/, "\n").lines.map(&:rstrip)
  title = name_lines.shift.to_s.strip
  title = 'Untitled' if title.empty?
  title_detail = name_lines.join("\n").strip
  page_body = page&.dig(:body).to_s.strip

  content_parts = []
  content_parts << title_detail unless title_detail.empty?
  unless page_body.empty? || normalized(title_detail).include?(normalized(page_body))
    content_parts << page_body
  end

  type = row['Type'].to_s.strip
  type = 'Uncategorized' if type.empty?
  grouped[type] << {
    'id' => page&.dig(:id) || "notion-row-#{index + 1}",
    'title' => title,
    'content' => content_parts.join("\n\n").strip,
    'notion' => {
      'createdDate' => row['Created Date'].to_s,
      'done' => row['Done?'].to_s == 'Yes',
      'status' => row['Status'].to_s,
      'type' => type,
      'updated' => row['Updated'].to_s
    }
  }
end

preferred_order = [
  'Constants', 'Remember', 'Goals', 'Grateful for',
  'Themes', 'Systems', 'Visualization', 'Lifestyle',
  'Habits to Add', 'Habits to stop', 'Little Happiness', 'Hard Things',
  'Selfless things', 'Try New Things', 'Experiences', 'Quotes',
  'Personal Todo', 'Professional Todo', 'Procrastination', 'Questions',
  'Ideas', 'Uncategorized'
]

column_names = preferred_order.select { |name| grouped.key?(name) }
column_names += grouped.keys.reject { |name| column_names.include?(name) }
columns = column_names.map.with_index do |name, index|
  {
    'id' => "notion-column-#{index + 1}-#{name.downcase.gsub(/[^a-z0-9]+/, '-')}",
    'title' => name,
    'cards' => grouped[name]
  }
end

persona = {
  'version' => 2,
  'source' => 'notion-export',
  'importedAt' => Time.now.utc.iso8601,
  'board' => { 'columns' => columns }
}

card_count = columns.sum { |column| column['cards'].length }
if dry_run
  puts "Dry run: #{columns.length} columns and #{card_count} cards."
  puts "Matched #{matched_pages} cards to exported Markdown pages."
  columns.each { |column| puts "  #{column['title']}: #{column['cards'].length}" }
  exit 0
end

document_url = "https://firestore.googleapis.com/v1/projects/#{project_id}/databases/(default)/documents/users/#{owner_uid}/meta/persona"
existing_code, existing_body = request_json(:get, document_url, access_token)

if existing_code == 200
  existing = JSON.parse(existing_body)
  backup_id = "personaBackup-#{Time.now.utc.strftime('%Y%m%d-%H%M%S')}"
  backup_url = document_url.sub(%r{/persona\z}, "/#{backup_id}")
  backup_code, backup_body = request_json(:patch, backup_url, access_token, { 'fields' => existing['fields'] || {} })
  abort "Could not back up the existing Persona (HTTP #{backup_code}): #{backup_body}" unless backup_code.between?(200, 299)
  puts "Backed up the previous Persona as #{backup_id}."
elsif existing_code != 404
  abort "Could not read the existing Persona (HTTP #{existing_code}): #{existing_body}"
end

payload = { 'fields' => persona.transform_values { |value| firestore_value(value) } }
write_code, write_body = request_json(:patch, document_url, access_token, payload)
abort "Persona import failed (HTTP #{write_code}): #{write_body}" unless write_code.between?(200, 299)

puts "Imported #{columns.length} columns and #{card_count} cards."
puts "Matched #{matched_pages} cards to exported Markdown pages."
columns.each { |column| puts "  #{column['title']}: #{column['cards'].length}" }
